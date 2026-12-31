import { randomUUID } from "node:crypto";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import * as v from "valibot";
import { crowd, follow, type Plan, party, type Step } from "./schedule.ts";
import { Counts, type Site, StandInGuest, StandInPlayer } from "./stand-ins.ts";

// Node gives up on an address after 250 ms, which a single lost packet exceeds.
setDefaultAutoSelectFamilyAttemptTimeout(8_000);

/** Any valid IDs: nothing here contacts YouTube. */
const videos = ["probe-song1", "probe-song2", "probe-song3", "probe-song4", "probe-song5"];

const settings = v.object({
  PROBE_ADDRESS: v.pipe(
    v.string(),
    // Scripted guests must never reach the real app.
    v.regex(/^(https:\/\/music-queue-probe\.[a-z0-9-]+\.workers\.dev|http:\/\/localhost:\d+)$/),
  ),
  PROBE_SESSION_KEY: v.pipe(v.string(), v.minLength(32)),
  PROBE_PLAN: v.picklist(["party", "crowd"]),
  /** Only for a quick local try: 30 means thirty times as fast. */
  PROBE_SPEED: v.optional(v.pipe(v.string(), v.transform(Number), v.minValue(1)), "1"),
});

async function run(site: Site, plan: Plan, log: (text: string) => void): Promise<void> {
  const player = new StandInPlayer(site, plan.songMs);
  // New people each time: an owner of an earlier run still has a paired player.
  const id = randomUUID().slice(0, 8);
  const owner = new StandInGuest(site, `${id}-owner`);
  const guests = Array.from(
    { length: plan.guests },
    (_, index) => new StandInGuest(site, `${id}-guest-${index}`),
  );
  await Promise.all([owner, ...guests].map((person) => person.signIn()));
  player.connect();
  const code = await owner.startRoom(await player.pairingCode);
  log("The room is open.");

  let added = 0;
  const act = (step: Step) => {
    if (step.type === "player-reconnects") player.connect();
    else if (step.type === "add") guests[step.guest]?.add(videos[added++] ?? "probe-song0");
    else {
      guests[step.guest]?.open(code).catch((error: unknown) => {
        site.counts.add(`opening failed: ${error instanceof Error ? error.message : "unknown"}`);
      });
    }
    if (step.type !== "open") log(step.type);
  };
  await follow(plan, { now: Date.now, sleep: (ms) => sleep(ms) }, act);

  log("The time is over.");
  owner.endRoom();
  await sleep(3_000);
  for (const person of [owner, ...guests]) person.leave();
  player.leave();
}

function faster(plan: Plan, speed: number): Plan {
  return {
    guests: plan.guests,
    lengthMs: plan.lengthMs / speed,
    songMs: plan.songMs / speed,
    steps: plan.steps.map((step) => ({ ...step, at: step.at / speed })),
  };
}

const read = v.safeParse(settings, process.env);
if (!read.success) {
  // Only the names: the error itself holds the whole environment, with the key in it.
  const names = read.issues.map((issue) => v.getDotPath(issue)).join(", ");
  console.error(`Missing or wrong: ${names}`);
  process.exit(1);
}
const given = read.output;
const counts = new Counts();
const log = (text: string) => console.log(new Date().toISOString(), text);
const chosen = given.PROBE_PLAN === "party" ? party() : crowd();
log(`${given.PROBE_PLAN} starts`);
await run(
  { address: given.PROBE_ADDRESS, key: given.PROBE_SESSION_KEY, counts },
  faster(chosen, given.PROBE_SPEED),
  log,
);
log("done");
console.log(JSON.stringify(counts.all, null, 2));
process.exit(0);
