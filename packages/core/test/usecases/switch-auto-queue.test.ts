import { expect, test } from "vitest";
import { connectionId, type EntryId, entryId } from "../../src/domain/ids.ts";
import {
  AUTO_PICK_MAX_SECONDS,
  AUTO_QUEUE_IDLE_MS,
  LOOKUP_TIMEOUT_MS,
} from "../../src/domain/limits.ts";
import type { FoundVideo } from "../../src/domain/song.ts";
import { connectMember } from "../../src/usecases/connect-member.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { moveSong } from "../../src/usecases/move-song.ts";
import { pauseRoom } from "../../src/usecases/pause-room.ts";
import { receiveLookup } from "../../src/usecases/receive-lookup.ts";
import { removeSong } from "../../src/usecases/remove-song.ts";
import { reportEnded } from "../../src/usecases/report-ended.ts";
import { reportPosition } from "../../src/usecases/report-position.ts";
import { reportStarted } from "../../src/usecases/report-started.ts";
import { resumeRoom } from "../../src/usecases/resume-room.ts";
import type { RoomView } from "../../src/usecases/room-view.ts";
import { runRoomEvent } from "../../src/usecases/run-room-event.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { switchAutoQueue } from "../../src/usecases/switch-auto-queue.ts";
import { wakeRoom } from "../../src/usecases/wake-room.ts";
import { MINUTE, SECOND } from "../domain/builders.ts";
import { ann, cur, owner, type Party, PLAYER, party, video } from "./world.ts";

const PLAYER_2 = connectionId("player-2");
const ok = { ok: true };
const forbidden = { ok: false, reason: "forbidden" };

const mixesOf = (p: Party) => p.world.to(PLAYER).filter((message) => message.type === "find-mix");
const newestMix = (p: Party) => mixesOf(p).at(-1)?.lookup ?? entryId("none");
const lookupsOf = (p: Party) => p.world.record(p.room).lookups;
const logged = (p: Party) => p.world.rooms.get(p.room)?.log.map((entry) => entry.event) ?? [];
const titleNow = (p: Party) => p.current?.entry.song.title;
const waitingId = (p: Party) =>
  p.world.record(p.room).room.playback.queue.entries[0]?.id ?? entryId("none");

function answer(p: Party, lookup: EntryId, videos: readonly FoundVideo[] | null) {
  return receiveLookup(p.world.deps, p.player(), { lookup, videos });
}

function turn(p: Party, isEnabled: boolean) {
  return switchAutoQueue(p.world.deps, p.from(owner.id), isEnabled);
}

async function start(p: Party): Promise<void> {
  await reportStarted(p.world.deps, p.player(), cur(p));
}

async function end(p: Party): Promise<void> {
  await reportEnded(p.world.deps, p.player(), cur(p));
}

/** "one" is playing and the speaker has been asked for a mix. */
async function asked(): Promise<Party> {
  const p = await party();
  await p.add(owner.id, "one");
  await start(p);
  expect(mixesOf(p)).toHaveLength(1);
  return p;
}

/** "one" is playing and the pick "auto" waits. */
async function picked(): Promise<Party> {
  const p = await asked();
  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual(["auto"]);
  return p;
}

test("asks once for a mix, plays it, and stays quiet when the next is not answered", async () => {
  const p = await party();
  const w = p.world;
  const mixes = () => w.to(PLAYER).filter((message) => message.type === "find-mix");
  await p.add(owner.id, "one");
  expect(mixes()).toEqual([]);
  await reportStarted(w.deps, p.player(), cur(p));
  await reportPosition(w.deps, p.player(), { play: cur(p), seconds: 3, number: 1 });
  expect(mixes()).toHaveLength(1);
  await receiveLookup(w.deps, p.player(), {
    lookup: mixes()[0]?.lookup ?? entryId("none"),
    videos: [video("auto")],
  });
  expect(p.waiting).toEqual(["auto"]);
  await reportEnded(w.deps, p.player(), cur(p));
  expect(p.current?.entry.song.title).toBe("auto");
  await reportStarted(w.deps, p.player(), cur(p));
  await w.advance(10 * MINUTE);
  expect(mixes()).toHaveLength(2);
  expect(w.record(p.room).lookups).toEqual([]);
});
test("a person's song beats a pick that is on its way", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await reportStarted(w.deps, p.player(), cur(p));
  const mix = w.to(PLAYER).find((message) => message.type === "find-mix");
  await p.add(owner.id, "two");
  await receiveLookup(w.deps, p.player(), {
    lookup: mix?.lookup ?? entryId("none"),
    videos: [video("auto")],
  });
  expect(p.waiting).toEqual(["two"]);
});

test("a mix is asked for by the song played and saved with its deadline", async () => {
  const p = await asked();
  const id = newestMix(p);
  expect(mixesOf(p)).toEqual([{ type: "find-mix", lookup: id, seed: video("one").videoId }]);
  const due = p.world.now + LOOKUP_TIMEOUT_MS;
  expect(lookupsOf(p)).toEqual([{ kind: "mix", id, due }]);
  expect(p.world.rooms.get(p.room)?.wakeAt).toBe(due);
});
test("a mix that cannot be saved is not asked for, and is asked for once it can", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  w.failNext = "room.change";
  await expect(start(p)).rejects.toThrow();
  expect(mixesOf(p)).toEqual([]);
  await start(p);
  expect(mixesOf(p)).toHaveLength(1);
});
test("an event that changes nothing while a mix is on its way saves and sends nothing", async () => {
  const p = await asked();
  const w = p.world;
  const { roomWrites } = w.count;
  w.sent.length = 0;
  await wakeRoom(w.deps, p.room);
  await answer(p, entryId("unknown"), [video("auto")]);
  expect(w.count.roomWrites).toBe(roomWrites);
  expect(w.sent).toEqual([]);
});
test("a closing room asks for no mix", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  w.failNext = "room.remove"; // keeps the closing record to look at
  await runRoomEvent(w.deps, p.room, ({ room, draft, now }) => {
    room.reportStarted(cur(p), now);
    draft.isClosing = true;
    return { ok: true };
  });
  expect(w.record(p.room)).toMatchObject({
    isClosing: true,
    lookups: [],
    room: { autoQueue: { askedPick: null } },
  });
  expect(mixesOf(p)).toEqual([]);
});
test("an overdue mix is dropped by the wake-up alone, without a message to the player", async () => {
  const p = await asked();
  const w = p.world;
  w.sent.length = 0;
  await w.advance(LOOKUP_TIMEOUT_MS - 1);
  expect(lookupsOf(p)).toHaveLength(1);
  await w.advance(1);
  expect(lookupsOf(p)).toEqual([]);
  // The drop itself is silent; pages hear only that picking failed.
  expect(w.sent.filter(({ to }) => to !== PLAYER).map(({ message }) => message.type)).toEqual([
    "room",
  ]);
  expect(w.to(PLAYER)).toEqual([]);
});
test("a mix is nobody's: no page is told its ID and no one's lookups are used", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const { askedAt, lookupCount } = w.record(p.room);
  w.sent.length = 0;
  await start(p);
  const id = newestMix(p);
  await answer(p, id, null);
  const toPages = w.sent.filter(({ to }) => to !== PLAYER);
  // A failed mix changes what comes after the queue, so pages get a new view, never the mix's ID.
  expect(toPages.map(({ message }) => message.type)).toEqual(["room", "log", "room"]);
  expect(JSON.stringify(toPages)).not.toContain(`"${id}"`);
  expect(w.record(p.room)).toMatchObject({ askedAt, lookupCount });
});
test("a mix answered after the speaker reconnects still counts", async () => {
  const p = await asked();
  const w = p.world;
  await disconnectPlayer(w.deps, p.player());
  await p.connect({ play: cur(p), state: "sounding", atSeconds: 5 }, PLAYER_2);
  const reply = { lookup: newestMix(p), videos: [video("auto")] };
  await receiveLookup(w.deps, p.player(PLAYER_2), reply);
  expect(p.waiting).toEqual(["auto"]);
});

test("an accepted pick is logged once, however often the answer comes", async () => {
  const p = await asked();
  const id = newestMix(p);
  await answer(p, id, [video("auto")]);
  await answer(p, id, [video("other")]);
  expect(p.waiting).toEqual(["auto"]);
  expect(logged(p).filter((event) => event.type === "auto-picked")).toMatchObject([
    { entry: { song: { title: "auto" }, addedBy: "auto" } },
  ]);
  expect(lookupsOf(p)).toEqual([]);
});
test("a pick accepted while nothing plays starts at once", async () => {
  const p = await asked();
  const w = p.world;
  const id = newestMix(p);
  await end(p);
  expect(p.current).toBeNull();
  const commands = w.playback(PLAYER).length;
  await answer(p, id, [video("auto")]);
  expect(titleNow(p)).toBe("auto");
  expect(w.playback(PLAYER).slice(commands)).toMatchObject([
    { play: { id: cur(p), videoId: video("auto").videoId } },
  ]);
});

const unsuitable: readonly FoundVideo[] = [
  video("one"), // playing now
  { ...video("live"), isLive: true },
  { ...video("long"), durationSeconds: AUTO_PICK_MAX_SECONDS + 1 },
  { ...video("unknown"), durationSeconds: null },
];
const fruitless: readonly (readonly [string, (p: Party) => Promise<unknown>])[] = [
  ["failed", (p) => answer(p, newestMix(p), null)],
  ["empty", (p) => answer(p, newestMix(p), [])],
  ["unsuitable", (p) => answer(p, newestMix(p), unsuitable)],
  ["expired", (p) => p.world.advance(LOOKUP_TIMEOUT_MS)],
  [
    "late",
    (p) => {
      p.world.now += LOOKUP_TIMEOUT_MS; // the alarm has not run yet
      return answer(p, newestMix(p), [video("auto")]);
    },
  ],
];
test.each(fruitless)("after a mix that is %s the room goes quiet", async (_, fail) => {
  const p = await asked();
  const w = p.world;
  await fail(p);
  expect(lookupsOf(p)).toEqual([]);
  expect(p.waiting).toEqual([]);
  await end(p);
  await setVolume(w.deps, p.from(owner.id), 50);
  await turn(p, false);
  await turn(p, true);
  await w.advance(10 * MINUTE);
  expect(p.current).toBeNull();
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: null });
  expect(mixesOf(p)).toHaveLength(1);
});
test.each(fruitless)(
  "after a mix that is %s a person's song leads to one new one",
  async (_, fail) => {
    const p = await asked();
    await fail(p);
    await p.add(owner.id, "two");
    expect(p.waiting).toEqual(["two"]);
    expect(mixesOf(p)).toHaveLength(1);
    await end(p);
    await start(p);
    expect(titleNow(p)).toBe("two");
    expect(mixesOf(p)).toHaveLength(2);
    await answer(p, newestMix(p), [video("auto")]);
    expect(p.waiting).toEqual(["auto"]);
  },
);

test("a person's song drops the mix on its way, and another is asked for once it plays", async () => {
  const p = await asked();
  const old = newestMix(p);
  await p.add(owner.id, "two");
  expect(lookupsOf(p)).toEqual([]);
  await end(p);
  expect(mixesOf(p)).toHaveLength(2);
  await answer(p, old, [video("auto")]);
  expect(p.waiting).toEqual([]);
  expect(lookupsOf(p)).toMatchObject([{ kind: "mix", id: newestMix(p) }]);
});
test("dropping a mix leaves people's own lookups pending", async () => {
  const p = await asked();
  const ask = p.from(owner.id);
  await runRoomEvent(p.world.deps, p.room, ({ room, draft, now }) => {
    const { person, command: id } = ask;
    const due = now + LOOKUP_TIMEOUT_MS;
    draft.lookups = [
      ...draft.lookups,
      { kind: "person", videoId: null, id, person, order: 9, due },
    ];
    room.addSong({ entryId: entryId("two"), song: video("two"), by: owner.id });
    return { ok: true };
  });
  expect(lookupsOf(p)).toMatchObject([{ kind: "person", id: ask.command }]);
});
test("a person's song replaces a waiting pick", async () => {
  const p = await picked();
  await p.add(owner.id, "two");
  expect(p.waiting).toEqual(["two"]);
  expect(titleNow(p)).toBe("one");
});
test("a person's song does not interrupt a pick that plays", async () => {
  const p = await picked();
  await end(p);
  const play = cur(p);
  await p.add(owner.id, "two");
  expect(cur(p)).toBe(play);
  expect(titleNow(p)).toBe("auto");
  expect(p.waiting).toEqual(["two"]);
});

test("the owner removes a waiting pick, a guest cannot", async () => {
  const p = await picked();
  await p.join(ann);
  const id = waitingId(p);
  expect(await removeSong(p.world.deps, p.from(ann.id), id)).toEqual(forbidden);
  expect(p.waiting).toEqual(["auto"]);
  expect(await removeSong(p.world.deps, p.from(owner.id), id)).toEqual(ok);
  expect(p.waiting).toEqual([]);
});
test("a removed pick is replaced by another, never by itself", async () => {
  const p = await picked();
  await removeSong(p.world.deps, p.from(owner.id), waitingId(p));
  expect(mixesOf(p)).toHaveLength(2);
  await answer(p, newestMix(p), [video("auto"), video("other")]);
  expect(p.waiting).toEqual(["other"]);
});
test("a waiting pick cannot be moved", async () => {
  const p = await picked();
  expect(await moveSong(p.world.deps, p.from(owner.id), waitingId(p), 0)).toEqual({
    ok: false,
    reason: "auto-pick",
  });
  expect(p.waiting).toEqual(["auto"]);
});

test("the owner switches the auto queue, and only a real switch is logged", async () => {
  const p = await party();
  const isOn = () => p.world.record(p.room).room.autoQueue.isEnabled;
  const before = logged(p).length;
  expect(await turn(p, true)).toEqual(ok);
  expect(logged(p)).toHaveLength(before);
  expect(await turn(p, false)).toEqual(ok);
  expect(await turn(p, false)).toEqual(ok);
  expect(isOn()).toBe(false);
  expect(await turn(p, true)).toEqual(ok);
  expect(isOn()).toBe(true);
  expect(logged(p).slice(before)).toEqual([
    { type: "auto-queue-switched", enabled: false, by: owner.id },
    { type: "auto-queue-switched", enabled: true, by: owner.id },
  ]);
});
test("a guest cannot switch the auto queue", async () => {
  const p = await picked();
  await p.join(ann);
  for (const isEnabled of [false, true]) {
    expect(await switchAutoQueue(p.world.deps, p.from(ann.id), isEnabled)).toEqual(forbidden);
  }
  expect(p.world.record(p.room).room.autoQueue.isEnabled).toBe(true);
  expect(p.waiting).toEqual(["auto"]);
});
test("switched off, a song that starts asks for no mix until the auto queue is on again", async () => {
  const p = await party();
  await turn(p, false);
  await p.add(owner.id, "one");
  await start(p);
  expect(mixesOf(p)).toEqual([]);
  await turn(p, true);
  expect(mixesOf(p)).toHaveLength(1);
});
test("switching off drops the waiting pick, and switching on asks for another", async () => {
  const p = await picked();
  await turn(p, false);
  expect(p.waiting).toEqual([]);
  expect(mixesOf(p)).toHaveLength(1);
  await turn(p, true);
  expect(mixesOf(p)).toHaveLength(2);
});
test("an answer after off and on again counts, without asking twice", async () => {
  const p = await asked();
  await turn(p, false);
  expect(lookupsOf(p)).toHaveLength(1);
  await turn(p, true);
  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual(["auto"]);
  expect(mixesOf(p)).toHaveLength(1);
});
test("an answer while off is used up, and the room asks again once it is on", async () => {
  const p = await asked();
  const id = newestMix(p);
  await turn(p, false);
  await answer(p, id, [video("auto")]);
  expect(p.waiting).toEqual([]);
  expect(lookupsOf(p)).toEqual([]);
  await turn(p, true);
  expect(mixesOf(p)).toHaveLength(2);
  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual(["auto"]);
});

test("at 3 idle hours the waiting pick is dropped and nothing is asked until someone acts", async () => {
  const p = await picked();
  const w = p.world;
  await w.advance(AUTO_QUEUE_IDLE_MS);
  expect(p.waiting).toEqual([]);
  expect(logged(p).at(-1)).toEqual({ type: "auto-queue-rested" });
  await end(p);
  expect(p.current).toBeNull();
  expect(mixesOf(p)).toHaveLength(1);
  await setVolume(w.deps, p.from(owner.id), 50);
  expect(mixesOf(p)).toHaveLength(2);
});
async function viewOf(p: Party): Promise<RoomView> {
  const connected = await connectMember(p.world.copy().deps, {
    room: p.room,
    profile: owner,
    isDeliberate: false,
  });
  if (!connected.ok) throw new Error(connected.reason);
  return connected.view;
}

function lastView(p: Party, person: typeof owner): RoomView {
  const rooms = p.world
    .to(connectionId(`tab-${person.id}`))
    .filter((message) => message.type === "room");
  const last = rooms.at(-1);
  if (last?.type !== "room") throw new Error("No room view");
  return last.view;
}

test("the view says what comes after the queue", async () => {
  const p = await party();
  expect((await viewOf(p)).afterQueue).toBe("needs-a-song");
  expect((await viewOf(p)).isAutoQueueOn).toBe(true);

  await pauseRoom(p.world.deps, p.from(owner.id), null);
  await p.add(owner.id, "one");
  expect(p.waiting).toEqual(["one"]);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");

  await resumeRoom(p.world.deps, p.from(owner.id), null);
  expect(p.current?.hasStarted).toBe(false);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");

  await start(p);
  expect(mixesOf(p)).toHaveLength(1);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");

  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual(["auto"]);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");

  await end(p);
  expect(titleNow(p)).toBe("auto");
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
});

test("a failed mix is told to every page, and a new song takes it back", async () => {
  const failed: readonly (readonly [string, (p: Party, mix: EntryId) => Promise<unknown>])[] = [
    ["null", (p, mix) => answer(p, mix, null)],
    ["empty", (p, mix) => answer(p, mix, [])],
    ["unsuitable", (p, mix) => answer(p, mix, unsuitable)],
    ["timeout", (p) => p.world.advance(LOOKUP_TIMEOUT_MS)],
  ];
  for (const [, fail] of failed) {
    const p = await asked();
    await p.join(ann);
    const mix = newestMix(p);
    p.world.sent.length = 0;
    await fail(p, mix);
    expect((await viewOf(p)).afterQueue).toBe("nothing-found");
    expect(lastView(p, owner).afterQueue).toBe("nothing-found");
    expect(lastView(p, ann).afterQueue).toBe("nothing-found");
    await p.add(owner.id, "two");
    expect((await viewOf(p)).afterQueue).toBe("similar-songs");
    expect(lastView(p, owner).afterQueue).toBe("similar-songs");
    expect(lastView(p, ann).afterQueue).toBe("similar-songs");
  }
});

test("off, resting and awake again are told", async () => {
  const p = await picked();
  await p.join(ann);
  await turn(p, false);
  expect((await viewOf(p)).afterQueue).toBe("stops");
  expect((await viewOf(p)).isAutoQueueOn).toBe(false);
  expect(lastView(p, owner).afterQueue).toBe("stops");
  expect(lastView(p, ann).afterQueue).toBe("stops");

  await turn(p, true);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
  expect(lastView(p, owner).afterQueue).toBe("similar-songs");
  expect(lastView(p, ann).afterQueue).toBe("similar-songs");
  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual(["auto"]);

  await p.world.advance(AUTO_QUEUE_IDLE_MS);
  expect((await viewOf(p)).afterQueue).toBe("resting");
  expect(lastView(p, owner).afterQueue).toBe("resting");
  expect(lastView(p, ann).afterQueue).toBe("resting");

  await setVolume(p.world.deps, p.from(owner.id), 50);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
  expect(lastView(p, owner).afterQueue).toBe("similar-songs");
  expect(lastView(p, ann).afterQueue).toBe("similar-songs");
});

/** Each named song starts, so it becomes a seed, and a mix is asked for the last one. */
async function seedsPlaying(...names: string[]): Promise<Party> {
  const p = await party();
  for (const [index, name] of names.entries()) {
    await p.add(owner.id, name);
    await start(p);
    if (index < names.length - 1) await end(p);
  }
  expect(mixesOf(p).length).toBeGreaterThan(0);
  return p;
}

const seedsAsked = (p: Party, from: number) =>
  mixesOf(p)
    .slice(from)
    .map((mix) => mix.seed);

test.each(fruitless)(
  "after a mix that is %s the next song is tried, and then its pick plays on",
  async (_, fail) => {
    const p = await seedsPlaying("one", "two");
    const from = mixesOf(p).length - 1;
    expect((await viewOf(p)).afterQueue).toBe("similar-songs");
    await fail(p);
    expect(mixesOf(p)).toHaveLength(from + 2);
    expect(seedsAsked(p, from)[1]).not.toBe(seedsAsked(p, from)[0]);
    expect((await viewOf(p)).afterQueue).toBe("similar-songs");
    await answer(p, newestMix(p), [video("auto")]);
    expect(p.waiting).toEqual(["auto"]);
    expect((await viewOf(p)).afterQueue).toBe("similar-songs");
    await end(p);
    expect(titleNow(p)).toBe("auto");
    await start(p);
    expect(titleNow(p)).toBe("auto");
  },
);
test("the room goes quiet only when every song has been tried once", async () => {
  const p = await seedsPlaying("one", "two", "three");
  const from = mixesOf(p).length - 1;
  await answer(p, newestMix(p), null);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
  await answer(p, newestMix(p), null);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
  await answer(p, newestMix(p), null);
  expect(seedsAsked(p, from)).toHaveLength(3);
  expect(new Set(seedsAsked(p, from)).size).toBe(3);
  expect(mixesOf(p)).toHaveLength(from + 3);
  expect(lookupsOf(p)).toEqual([]);
  expect((await viewOf(p)).afterQueue).toBe("nothing-found");
  await setVolume(p.world.deps, p.from(owner.id), 50);
  expect(mixesOf(p)).toHaveLength(from + 3);
});
test("a pick that works starts the count again", async () => {
  const p = await seedsPlaying("one", "two");
  await answer(p, newestMix(p), null);
  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual(["auto"]);
  await end(p);
  await start(p);
  const failed = newestMix(p);
  const seed = mixesOf(p).at(-1)?.seed;
  await answer(p, failed, null);
  expect(mixesOf(p).at(-1)?.lookup).not.toBe(failed);
  expect(mixesOf(p).at(-1)?.seed).not.toBe(seed);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
});
test("a person's song starts the count again", async () => {
  const p = await seedsPlaying("one", "two");
  await answer(p, newestMix(p), null);
  await answer(p, newestMix(p), null);
  expect((await viewOf(p)).afterQueue).toBe("nothing-found");
  await p.add(owner.id, "three");
  await end(p);
  await start(p);
  const failed = newestMix(p);
  const seed = mixesOf(p).at(-1)?.seed;
  await answer(p, failed, null);
  expect(mixesOf(p).at(-1)?.lookup).not.toBe(failed);
  expect(mixesOf(p).at(-1)?.seed).not.toBe(seed);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
});
test("a song that starts after all others failed still gets its turn", async () => {
  const p = await asked();
  await answer(p, newestMix(p), null);
  expect((await viewOf(p)).afterQueue).toBe("nothing-found");
  await p.add(owner.id, "two");
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
  await end(p);
  expect(titleNow(p)).toBe("two");
  expect(p.current?.hasStarted).toBe(false);
  expect(mixesOf(p).at(-1)?.seed).toBe(video("one").videoId);
  await answer(p, newestMix(p), null);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
  const before = mixesOf(p).length;
  await start(p);
  expect(mixesOf(p)).toHaveLength(before + 1);
  expect(mixesOf(p).at(-1)?.seed).toBe(video("two").videoId);
});
test("a sixth person's song gets its turn when it starts while a mix is on its way", async () => {
  const p = await seedsPlaying("one", "two", "three", "four", "five");
  await p.add(owner.id, "six");
  expect(lookupsOf(p)).toEqual([]);
  await end(p);
  expect(titleNow(p)).toBe("six");
  expect(p.current?.hasStarted).toBe(false);
  const onWay = newestMix(p);
  await start(p);
  expect(newestMix(p)).toBe(onWay);
  const from = mixesOf(p).length;
  await answer(p, onWay, null);
  while (lookupsOf(p).some((lookup) => lookup.kind === "mix")) {
    await answer(p, newestMix(p), null);
  }
  expect(seedsAsked(p, from)).toContain(video("six").videoId);
});
test("a speaker that is lost in the middle of a lookup does not silence the room", async () => {
  const p = await asked();
  const w = p.world;
  await disconnectPlayer(w.deps, p.player());
  await w.advance(LOOKUP_TIMEOUT_MS);
  expect((await viewOf(p)).afterQueue).toBe("similar-songs");
  await p.connect({ play: cur(p), state: "sounding", atSeconds: 5 }, PLAYER_2);
  const again = w.to(PLAYER_2).filter((message) => message.type === "find-mix");
  expect(again).toHaveLength(1);
  await receiveLookup(w.deps, p.player(PLAYER_2), {
    lookup: again[0]?.lookup ?? entryId("none"),
    videos: [video("auto")],
  });
  expect(p.waiting).toEqual(["auto"]);
});
test("a speaker that comes back before the lookup is overdue, without its answer, is asked again", async () => {
  const p = await asked();
  const w = p.world;
  await disconnectPlayer(w.deps, p.player());
  await p.connect({ play: cur(p), state: "sounding", atSeconds: 5 }, PLAYER_2);
  expect(w.to(PLAYER_2).filter((message) => message.type === "find-mix")).toEqual([]);
  await w.advance(LOOKUP_TIMEOUT_MS);
  const again = w.to(PLAYER_2).filter((message) => message.type === "find-mix");
  expect(again).toHaveLength(1);
  await receiveLookup(w.deps, p.player(PLAYER_2), {
    lookup: again[0]?.lookup ?? entryId("none"),
    videos: [video("auto")],
  });
  expect(p.waiting).toEqual(["auto"]);
});
test("a speaker that reconnects before its loss is noticed, without its answer, is asked again", async () => {
  const p = await asked();
  const w = p.world;
  await p.connect({ play: cur(p), state: "sounding", atSeconds: 5 }, PLAYER_2);
  await w.advance(LOOKUP_TIMEOUT_MS);
  expect(w.to(PLAYER_2).filter((message) => message.type === "find-mix")).toHaveLength(1);
});
test("when the speaker comes back, a room that had gone quiet looks again", async () => {
  const p = await asked();
  const w = p.world;
  await answer(p, newestMix(p), null);
  expect((await viewOf(p)).afterQueue).toBe("nothing-found");
  await disconnectPlayer(w.deps, p.player());
  await p.connect({ play: cur(p), state: "sounding", atSeconds: 5 }, PLAYER_2);
  const again = w.to(PLAYER_2).filter((message) => message.type === "find-mix");
  expect(again).toHaveLength(1);
  await receiveLookup(w.deps, p.player(PLAYER_2), {
    lookup: again[0]?.lookup ?? entryId("none"),
    videos: [video("auto")],
  });
  expect(p.waiting).toEqual(["auto"]);
});
test("a room saved with a pick nobody looks for asks again", async () => {
  const p = await asked();
  const saved = p.world.rooms.get(p.room);
  if (saved === undefined) throw new Error("No room");
  const { triedSeeds: _, ...autoQueue } = saved.record.room.autoQueue;
  saved.record = {
    ...saved.record,
    lookups: [],
    room: { ...saved.record.room, autoQueue },
  };
  await setVolume(p.world.deps, p.from(owner.id), 50);
  expect(mixesOf(p)).toHaveLength(2);
  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual(["auto"]);
});
test("switching off and on while a mix is on its way asks again", async () => {
  const answered = await asked();
  await turn(answered, false);
  await answer(answered, newestMix(answered), [video("auto")]);
  expect(answered.waiting).toEqual([]);
  expect(mixesOf(answered)).toHaveLength(1);
  await turn(answered, true);
  expect(mixesOf(answered)).toHaveLength(2);

  const overdue = await asked();
  await turn(overdue, false);
  await overdue.world.advance(LOOKUP_TIMEOUT_MS);
  expect(mixesOf(overdue)).toHaveLength(1);
  await turn(overdue, true);
  expect(mixesOf(overdue)).toHaveLength(2);
});
test("one person's song keeps the music going for 55 songs", async () => {
  const p = await party();
  await p.add(owner.id, "one");
  await start(p);
  const mix = [video("one"), ...Array.from({ length: 59 }, (_, i) => video(`mix-${i}`))];
  expect(new Set(mix.map((song) => song.videoId)).size).toBe(60);
  const played = ["one"];
  for (let n = 0; n < 55; n++) {
    await answer(p, newestMix(p), mix);
    expect(p.waiting).toHaveLength(1);
    await end(p);
    const title = titleNow(p);
    if (title === undefined) throw new Error("Expected an auto song");
    played.push(title);
    await start(p);
  }
  expect(played).toHaveLength(56);
  for (let i = 0; i + 50 <= played.length; i++) {
    const window = played.slice(i, i + 50);
    expect(new Set(window).size).toBe(window.length);
  }
});
test("waking the auto queue does not bring back an expired mix", async () => {
  const p = await asked();
  const w = p.world;
  await w.advance(AUTO_QUEUE_IDLE_MS);
  await setVolume(w.deps, p.from(owner.id), 50);
  expect(logged(p).at(-1)).toEqual({ type: "auto-queue-woke" });
  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual([]);
  expect(mixesOf(p)).toHaveLength(1);
});
test("a mix still on its way when the auto queue rests counts once it is awake", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await p.add(owner.id, "two");
  await start(p);
  await w.advance(AUTO_QUEUE_IDLE_MS - 5 * SECOND);
  await end(p); // "two" begins, nothing waits, and a mix is asked for
  await w.advance(5 * SECOND);
  expect(logged(p).at(-1)).toEqual({ type: "auto-queue-rested" });
  expect(lookupsOf(p)).toHaveLength(1);
  await setVolume(w.deps, p.from(owner.id), 50);
  await answer(p, newestMix(p), [video("auto")]);
  expect(p.waiting).toEqual(["auto"]);
  expect(mixesOf(p)).toHaveLength(1);
});
