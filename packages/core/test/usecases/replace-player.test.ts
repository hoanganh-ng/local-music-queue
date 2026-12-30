import { expect, test } from "vitest";
import { attemptKey, playerId } from "../../src/domain/ids.ts";
import {
  CLEANUP_RETRY_MS,
  MAX_WRONG_PAIRING_CODES,
  PAIRING_CODE_LIFETIME_MS,
} from "../../src/domain/limits.ts";
import { connectPlayer } from "../../src/usecases/connect-player.ts";
import type { Deps, PlayerSource } from "../../src/usecases/messages.ts";
import { offerPairingCode } from "../../src/usecases/offer-pairing-code.ts";
import { pairPlayer } from "../../src/usecases/pair-player.ts";
import { readPairing } from "../../src/usecases/read-pairing.ts";
import { replacePlayer } from "../../src/usecases/replace-player.ts";
import { routePlayer } from "../../src/usecases/route-player.ts";
import { runPlayerReport } from "../../src/usecases/run-room-event.ts";
import { startRoom } from "../../src/usecases/start-room.ts";
import { unpairPlayer } from "../../src/usecases/unpair-player.ts";
import { wakeRoom } from "../../src/usecases/wake-room.ts";
import {
  ann,
  atEveryStop,
  isAccepted,
  owner,
  Party,
  PLAYER,
  paired,
  party,
  speaker,
  typed,
  type World,
} from "./world.ts";

const second = playerId("speaker-2");
const stale = { ok: false, reason: "stale-confirmation" };
const wrongCode = { ok: false, reason: "wrong-code" };

/** What the owner needs for either change: a confirmation, and another speaker's code. */
async function confirm(world: World) {
  const seen = await readPairing(world.deps, owner.id);
  const offer = await offerPairingCode(world.deps, second);
  if (seen === null || !offer.ok) throw new Error("not ready");
  const claim = { by: owner.id, code: offer.code, attemptKey: attemptKey("k") };
  return { world, seen, claim };
}
type Confirmation = Awaited<ReturnType<typeof confirm>>;
async function confirmed(given?: Party) {
  const p = given ?? (await party());
  return { ...(await confirm(p.world)), p, former: p.player() };
}
type Ready = Awaited<ReturnType<typeof confirmed>>;
const replace = (s: Confirmation, deps: Deps = s.world.deps) =>
  replacePlayer(deps, s.claim, s.seen);
const unpair = (s: Confirmation, deps: Deps = s.world.deps) => unpairPlayer(deps, owner.id, s.seen);
const changes = [
  { name: "replacing", run: replace },
  { name: "unpairing", run: unpair },
];
type Run = typeof replace | typeof unpair;

function places(w: World) {
  return w.registry.registry.openRooms.rooms;
}

function wrongCodes(w: World) {
  return w.registry.registry.wrongPairingCodes.failures;
}

/**
 * Runs the change with something else happening just before its last use of the Registry, which is
 * the one that changes the pairing. An undisturbed run shows which one that is.
 */
async function overtakenAtTheEnd(run: Run, s: Ready, other: () => Promise<unknown>) {
  const undisturbed = await confirmed();
  const before = undisturbed.world.count.registryReads;
  expect(await run(undisturbed)).toEqual({ ok: true });
  let left = undisturbed.world.count.registryReads - before;
  const { registry } = s.world.deps;
  const result = await run(s, {
    ...s.world.deps,
    registry: {
      change: async (apply) => {
        if (--left === 0) await other();
        return registry.change(apply);
      },
    },
  });
  expect(left).toBe(0);
  return result;
}

test.each(changes)(
  "$name, stopped anywhere, never leaves a former speaker with a room",
  async ({ run }) => {
    const act = (s: Ready) => run(s);
    await atEveryStop(
      () => confirmed(),
      act,
      async (s) => {
        const { world: w, p, former } = s;
        const isFormer = async () => (await routePlayer(w.deps, speaker)) === "unpaired";
        const wasLive = w.rooms.get(p.room)?.record.isClosing === false;
        expect(await isAccepted(w, former)).toBe(wasLive);
        if (await isFormer()) expect(wasLive).toBe(false);
        await w.advance(CLEANUP_RETRY_MS);
        expect(w.rooms.has(p.room)).toBe(wasLive);
        expect(w.registry.registry.openRooms.rooms).toHaveLength(wasLive ? 1 : 0);
        if (!(await isFormer())) expect(await run(s)).toEqual({ ok: true });
        expect(await isFormer()).toBe(true);
        expect(await isAccepted(w, former)).toBe(false);
        expect(await unpairPlayer(w.deps, owner.id, s.seen)).toEqual(stale);
      },
    );
  },
);

test.each(changes)(
  "$name tells the former speaker to stop, then to get a pairing code",
  async ({ run }) => {
    const s = await confirmed();
    const { world: w } = s;
    w.notices.length = 0;
    expect(await run(s)).toEqual({ ok: true });
    expect(w.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
    expect(w.notices).toEqual([{ player: speaker, notice: { type: "get-pairing-code" } }]);
  },
);
test.each(changes)(
  "$name is saved before the former speaker is told, and stands if that fails",
  async ({ run }) => {
    const s = await confirmed();
    const { world: w } = s;
    const routes: unknown[] = [];
    const send = async () => {
      routes.push(await routePlayer(w.deps, speaker));
      throw new Error("Cannot reach the speaker");
    };
    const deps = { ...w.deps, players: { ...w.deps.players, send } };
    expect(await run(s, deps)).toEqual({ ok: true });
    expect(routes).toEqual(["unpaired"]);
  },
);
test.each(changes)(
  "$name rejects when the room cannot be ended, and can be asked again",
  async ({ run }) => {
    const s = await confirmed();
    const { world: w, former } = s;
    w.failNext = "room.change";
    await expect(run(s)).rejects.toThrow("Failed room.change");
    expect(await isAccepted(w, former)).toBe(true);
    expect(await readPairing(w.deps, owner.id)).toEqual(s.seen);
    expect(await run(s)).toEqual({ ok: true });
  },
);
test.each(changes)(
  "$name on a confirmation given before a room opened is stale",
  async ({ run }) => {
    const s = await confirmed();
    const { world: w, former } = s;
    const { registryWrites, roomWrites } = w.count;
    expect(await run({ ...s, seen: { ...s.seen, room: null } })).toEqual(stale);
    expect(w.count).toMatchObject({ registryWrites, roomWrites });
    expect(await isAccepted(w, former)).toBe(true);
  },
);
test.each(changes)(
  "$name spares a room the owner starts just before the pairing changes",
  async ({ run }) => {
    const s = await confirmed();
    const { world: w } = s;
    const result = await overtakenAtTheEnd(run, s, async () => {
      expect(w.rooms.size).toBe(0);
      expect(await startRoom(w.deps, owner)).toMatchObject({ ok: true });
    });
    expect(result).toEqual(stale);
    const [place] = places(w);
    if (place === undefined) throw new Error("the new room is gone");
    expect(place.id).not.toBe(s.p.room);
    const next = new Party(w, place.id);
    expect(await next.connect()).toEqual({ ok: true });
    expect(await isAccepted(w, next.player())).toBe(true);
    expect(await readPairing(w.deps, owner.id)).toEqual({ ...s.seen, room: place.id });
  },
);
test.each(changes)(
  "$name on an old confirmation spares the same machine paired again",
  async ({ run }) => {
    const s = await confirmed();
    const { world: w } = s;
    await unpairPlayer(w.deps, owner.id, s.seen);
    await paired(w);
    const again = await readPairing(w.deps, owner.id);
    expect(again?.pairing).not.toBe(s.seen.pairing);
    expect(await run(s)).toEqual(stale);
    expect(await routePlayer(w.deps, speaker)).toBe("wait");
    expect(await readPairing(w.deps, owner.id)).toEqual(again);
  },
);

test.each(changes)(
  "$name cannot be undone by an overlapping start that creates its room late",
  async ({ run }) => {
    const w = await paired();
    const formers: PlayerSource[] = [];
    // Collected, because startRoom would swallow an expectation failing inside its create call.
    const accepted: string[] = [];
    const tryFormer = async (when: string) => {
      for (const former of formers) {
        if ((await connectPlayer(w.deps, former, null)).ok) accepted.push(`connect ${when}`);
        if ((await runPlayerReport(w.deps, former, () => {})).ok) accepted.push(`report ${when}`);
      }
    };
    const playThenChange = async () => {
      const started = await startRoom(w.deps, owner);
      if (!started.ok) throw new Error(started.reason);
      const p = new Party(w, started.room);
      expect(await p.connect()).toEqual({ ok: true });
      const s = await confirmed(p);
      expect(await run(s)).toEqual({ ok: true });
      formers.push(s.former);
      await tryFormer("at once");
    };
    const { rooms } = w.deps;
    let calls = 0;
    const deps: Deps = {
      ...w.deps,
      rooms: {
        ...rooms,
        change: async (id, apply) => {
          const isLateCreate = ++calls === 1;
          if (isLateCreate) await playThenChange();
          const reply = await rooms.change(id, apply);
          if (isLateCreate) await tryFormer("after the late create");
          return reply;
        },
      },
    };
    expect(await startRoom(deps, owner)).toMatchObject({ ok: false });
    expect(formers).toHaveLength(1);
    await w.advance(CLEANUP_RETRY_MS);
    expect(w.rooms.size).toBe(0);
    expect(places(w)).toEqual([]);
    await tryFormer("in the end");
    expect(accepted).toEqual([]);
  },
);

const published = [
  ...changes.map((change) => ({
    ...change,
    how: "even if stopped before removing it",
    stops: true,
  })),
  ...changes.map((change) => ({ ...change, how: "even if asked twice at once", stops: false })),
];
test.each(published)(
  "$name ends a room published while it was being closed, $how",
  async ({ run, stops }) => {
    const w = await paired();
    const { rooms, registry } = w.deps;
    const formers: PlayerSource[] = [];
    const answers: unknown[] = [];
    const accepted: string[] = [];
    const tryFormer = async (when: string) => {
      for (const former of formers) {
        if ((await connectPlayer(w.deps, former, null)).ok) accepted.push(`connect ${when}`);
        if ((await runPlayerReport(w.deps, former, () => {})).ok) accepted.push(`report ${when}`);
      }
    };
    let isAsked = false;
    const askAgain = async (s: Confirmation) => {
      if (isAsked) return;
      isAsked = true;
      answers.push(await run(s));
      await tryFormer("after the change");
    };

    let changing: Promise<unknown> = Promise.resolve();
    /** Asks for the change, and goes on once the closing has seen that there is no room yet. */
    const changeMeanwhile = async () => {
      const s = await confirm(w);
      await new Promise<void>((hasLooked) => {
        let uses = 0;
        const deps: Deps = {
          ...w.deps,
          registry: {
            change: async (apply) => {
              if (++uses === 2) {
                hasLooked();
                const started = await starting;
                if (!started.ok) throw new Error(started.reason);
                const p = new Party(w, started.room);
                answers.push(await p.connect());
                formers.push(p.player());
              }
              return registry.change(apply);
            },
          },
          rooms: {
            ...rooms,
            remove: async (id) => {
              if (stops) throw new Error("Stopped before removing");
              await askAgain(s);
              return rooms.remove(id);
            },
          },
        };
        changing = run(s, deps).catch(async (error: unknown) => {
          answers.push(String(error));
          await askAgain(s);
        });
      });
    };
    let isFirst = true;
    const slow: Deps = {
      ...w.deps,
      rooms: {
        ...rooms,
        change: async (id, apply) => {
          if (isFirst) {
            isFirst = false;
            await changeMeanwhile();
          }
          return rooms.change(id, apply);
        },
      },
    };
    const starting: ReturnType<typeof startRoom> = startRoom(slow, owner);
    expect(await starting).toMatchObject({ ok: true });
    await changing;
    expect(answers).toEqual([
      { ok: true }, // the speaker connects
      ...(stops ? ["Error: Stopped before removing"] : []),
      { ok: true }, // the change asked for again
    ]);
    await w.advance(CLEANUP_RETRY_MS);
    await tryFormer("in the end");
    expect(accepted).toEqual([]);
    expect(w.rooms.size).toBe(0);
    expect(places(w)).toEqual([]);
  },
);

test("a wrong code counts and leaves the room playing", async () => {
  const s = await confirmed();
  const { world: w, former, claim } = s;
  const wrong = { ...claim, code: typed("ZZZZZZZZ") };
  for (let i = 1; i <= MAX_WRONG_PAIRING_CODES; i++) {
    expect(await replacePlayer(w.deps, wrong, s.seen)).toEqual(wrongCode);
    expect(wrongCodes(w)).toEqual([[claim.attemptKey, Array(i).fill(w.now)]]);
  }
  expect(await replacePlayer(w.deps, claim, s.seen)).toEqual({
    ok: false,
    reason: "too-many-attempts",
  });
  expect(await isAccepted(w, former)).toBe(true);
  expect(await readPairing(w.deps, owner.id)).toEqual(s.seen);
});
test("a code that expires while the room is ending is refused and counted once", async () => {
  const s = await confirmed();
  const { world: w } = s;
  const result = await overtakenAtTheEnd(replace, s, async () => {
    w.now += PAIRING_CODE_LIFETIME_MS;
  });
  expect(result).toEqual(wrongCode);
  expect(wrongCodes(w)).toEqual([[s.claim.attemptKey, [w.now]]]);
  expect(await readPairing(w.deps, owner.id)).toEqual({ ...s.seen, room: null });
});
test("a code someone else uses while the room is ending is refused and counted once", async () => {
  const s = await confirmed();
  const { world: w } = s;
  const theirs = { ...s.claim, by: ann.id, attemptKey: attemptKey("ann") };
  const result = await overtakenAtTheEnd(replace, s, async () => {
    expect(await pairPlayer(w.deps, theirs)).toEqual({ ok: true });
  });
  expect(result).toEqual(wrongCode);
  expect(wrongCodes(w)).toEqual([[s.claim.attemptKey, [w.now]]]);
  expect(await readPairing(w.deps, owner.id)).toEqual({ ...s.seen, room: null });
  expect(w.registry.registry.pairings.paired).toContainEqual([ann.id, second]);
});
test("nothing left over from before a replacement touches the next room", async () => {
  const s = await confirmed();
  const { world: w, p, former } = s;
  expect(await replacePlayer(w.deps, s.claim, s.seen)).toEqual({ ok: true });
  w.online.add(second);
  const started = await startRoom(w.deps, owner);
  if (!started.ok) throw new Error(started.reason);
  const next = new Party(w, started.room);
  await next.connect();
  expect(await routePlayer(w.deps, second)).toEqual({
    room: next.room,
    pairing: next.player().pairing,
  });
  const before = structuredClone(w.rooms);

  expect(await runPlayerReport(w.deps, former, () => {})).toEqual({
    ok: false,
    reason: "room-ended",
  });
  const intruder = { ...former, room: next.room }; // even on the same connection ID
  const refused = { ok: false, reason: "not-the-player" };
  expect(await runPlayerReport(w.deps, intruder, () => {})).toEqual(refused);
  expect(await connectPlayer(w.deps, intruder, null)).toEqual(refused);
  for (const { run } of changes) expect(await run(s)).toEqual(stale);
  await wakeRoom(w.deps, p.room);
  await w.advance(CLEANUP_RETRY_MS);

  expect(w.rooms).toEqual(before);
  expect(places(w).map((place) => place.id)).toEqual([next.room]);
});
test("a paired speaker has no code left that could replace it with itself", async () => {
  const w = await paired();
  expect(await offerPairingCode(w.deps, speaker)).toEqual({ ok: false, reason: "already-paired" });
  expect(w.registry.registry.pairings.waiting).toEqual([]);
});

test("unpairs without a room", async () => {
  const w = await paired();
  const seen = await readPairing(w.deps, owner.id);
  if (seen === null) throw new Error("not paired");
  expect(await unpairPlayer(w.deps, owner.id, seen)).toEqual({ ok: true });
  expect(await routePlayer(w.deps, speaker)).toBe("unpaired");
  expect(await readPairing(w.deps, owner.id)).toBeNull();
  expect(w.count.roomReads).toBe(0);
  expect(w.notices).toEqual([{ player: speaker, notice: { type: "get-pairing-code" } }]);
});
test("unpairing gives back the place of a room that was still starting", async () => {
  const w = await paired();
  w.steps = 0;
  w.stopAfter = 1; // reserved, not yet created
  await startRoom(w.deps, owner);
  w.stopAfter = Number.POSITIVE_INFINITY;
  const seen = await readPairing(w.deps, owner.id);
  if (seen === null || seen.room === null) throw new Error("nothing reserved");
  expect(await unpairPlayer(w.deps, owner.id, seen)).toEqual({ ok: true });
  expect(places(w)).toEqual([]);
  expect(w.registry.starting).toEqual([]);
});
test("another person cannot use the owner's confirmation", async () => {
  const s = await confirmed();
  const { world: w } = s;
  expect(await unpairPlayer(w.deps, ann.id, s.seen)).toEqual(stale);
  expect(await replacePlayer(w.deps, { ...s.claim, by: ann.id }, s.seen)).toEqual(stale);
  expect(await isAccepted(w, s.former)).toBe(true);
});
