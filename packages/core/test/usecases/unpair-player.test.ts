import { expect, test } from "vitest";
import { playerId } from "../../src/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "../../src/domain/limits.ts";
import { connectPlayer } from "../../src/usecases/connect-player.ts";
import type { Deps, PlayerSource } from "../../src/usecases/messages.ts";
import { readSpeakers } from "../../src/usecases/read-speakers.ts";
import { routePlayer } from "../../src/usecases/route-player.ts";
import { runPlayerReport } from "../../src/usecases/run-room-event.ts";
import { startRoom } from "../../src/usecases/start-room.ts";
import { unpairPlayer } from "../../src/usecases/unpair-player.ts";
import { wakeRoom } from "../../src/usecases/wake-room.ts";
import { HOUR } from "../domain/builders.ts";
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
  type World,
} from "./world.ts";

const second = playerId("speaker-2");
const stale = { ok: false, reason: "stale-confirmation" };

const confirm = (world: World) => ({ world, seen: world.seen() });
type Confirmation = ReturnType<typeof confirm>;
async function confirmed(given?: Party) {
  const p = given ?? (await party());
  return { ...confirm(p.world), p, former: p.player() };
}
type Ready = Awaited<ReturnType<typeof confirmed>>;
const unpair = (s: Confirmation, deps: Deps = s.world.deps) => unpairPlayer(deps, owner.id, s.seen);
function places(w: World) {
  return w.registry.registry.openRooms.rooms;
}

/**
 * Runs the change with something else happening just before its last use of the Registry, which is
 * the one that changes the pairing. An undisturbed run shows which one that is.
 */
async function overtakenAtTheEnd(s: Ready, other: () => Promise<unknown>) {
  const undisturbed = await confirmed();
  const before = undisturbed.world.count.registryReads;
  expect(await unpair(undisturbed)).toEqual({ ok: true });
  let left = undisturbed.world.count.registryReads - before;
  const { registry } = s.world.deps;
  const result = await unpair(
    s,
    s.world.with({
      registry: {
        change: async (apply) => {
          if (--left === 0) await other();
          return registry.change(apply);
        },
      },
    }),
  );
  expect(left).toBe(0);
  return result;
}

test("unpairing, stopped anywhere, never leaves a former speaker with a room", async () => {
  const act = (s: Ready) => unpair(s);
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
      if (!(await isFormer())) expect(await unpair(s)).toEqual({ ok: true });
      expect(await isFormer()).toBe(true);
      expect(await isAccepted(w, former)).toBe(false);
      expect(await unpairPlayer(w.deps, owner.id, s.seen)).toEqual(stale);
    },
  );
});

test("unpairing tells the former speaker to stop, then to get a pairing code", async () => {
  const s = await confirmed();
  const { world: w } = s;
  w.notices.length = 0;
  expect(await unpair(s)).toEqual({ ok: true });
  expect(w.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
  expect(w.notices).toEqual([{ player: speaker, notice: { type: "get-pairing-code" } }]);
});
test("unpairing is saved before the former speaker is told, and stands if that fails", async () => {
  const s = await confirmed();
  const { world: w } = s;
  const routes: unknown[] = [];
  const send = async () => {
    routes.push(await routePlayer(w.deps, speaker));
    throw new Error("Cannot reach the speaker");
  };
  const deps = { ...w.deps, players: { ...w.deps.players, send } };
  expect(await unpair(s, deps)).toEqual({ ok: true });
  expect(routes).toEqual(["unpaired"]);
});
test("unpairing rejects when the room cannot be ended, and can be asked again", async () => {
  const s = await confirmed();
  const { world: w, former } = s;
  w.failNext = "room.change";
  await expect(unpair(s)).rejects.toThrow("Failed room.change");
  expect(await isAccepted(w, former)).toBe(true);
  expect(w.seen()).toEqual(s.seen);
  expect(await unpair(s)).toEqual({ ok: true });
});
test("unpairing on a confirmation given before a room opened is stale", async () => {
  const s = await confirmed();
  const { world: w, former } = s;
  const { registryWrites, roomWrites } = w.count;
  expect(await unpair({ ...s, seen: { ...s.seen, room: null } })).toEqual(stale);
  expect(w.count).toMatchObject({ registryWrites, roomWrites });
  expect(await isAccepted(w, former)).toBe(true);
});
test("unpairing spares a room the owner starts just before the pairing changes", async () => {
  const s = await confirmed();
  const { world: w } = s;
  const result = await overtakenAtTheEnd(s, async () => {
    expect(w.rooms.size).toBe(0);
    expect(await w.start()).toMatchObject({ ok: true });
  });
  expect(result).toEqual(stale);
  const [place] = places(w);
  if (place === undefined) throw new Error("the new room is gone");
  expect(place.id).not.toBe(s.p.room);
  const next = new Party(w, place.id);
  expect(await next.connect()).toEqual({ ok: true });
  expect(await isAccepted(w, next.player())).toBe(true);
  expect(w.seen()).toEqual({ ...s.seen, room: { id: place.id, turn: 1 } });
});
test("unpairing on an old confirmation spares the same machine paired again", async () => {
  const s = await confirmed();
  const { world: w } = s;
  await unpairPlayer(w.deps, owner.id, s.seen);
  await paired(w);
  const again = w.seen();
  expect(again?.pairing).not.toBe(s.seen.pairing);
  expect(await unpair(s)).toEqual(stale);
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
  expect(w.seen()).toEqual(again);
});

test("unpairing cannot be undone by an overlapping start that creates its room late", async () => {
  const w = await paired();
  const formers: PlayerSource[] = [];
  // Collected, because startRoom would swallow an expectation failing inside its create call.
  const accepted: string[] = [];
  const tryFormer = async (when: string) => {
    for (const former of formers) {
      if ((await connectPlayer(w.deps, { ...former, turn: 1 }, null)).ok)
        accepted.push(`connect ${when}`);
      if ((await runPlayerReport(w.deps, former, () => {})).ok) accepted.push(`report ${when}`);
    }
  };
  const playThenChange = async () => {
    const started = await w.start();
    if (!started.ok) throw new Error(started.reason);
    const p = new Party(w, started.room);
    expect(await p.connect()).toEqual({ ok: true });
    const s = await confirmed(p);
    expect(await unpair(s)).toEqual({ ok: true });
    formers.push(s.former);
    await tryFormer("at once");
  };
  const { rooms } = w.deps;
  let calls = 0;
  const deps = w.with({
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
  });
  expect(await w.start(owner, deps)).toMatchObject({ ok: false });
  expect(formers).toHaveLength(1);
  await w.advance(CLEANUP_RETRY_MS);
  expect(w.rooms.size).toBe(0);
  expect(places(w)).toEqual([]);
  await tryFormer("in the end");
  expect(accepted).toEqual([]);
});

test.each([
  { how: "even if stopped before removing it", stops: true },
  { how: "even if asked twice at once", stops: false },
])("unpairing ends a room published while it was being closed, $how", async ({ stops }) => {
  const w = await paired();
  const { rooms, registry } = w.deps;
  const formers: PlayerSource[] = [];
  const answers: unknown[] = [];
  const accepted: string[] = [];
  const tryFormer = async (when: string) => {
    for (const former of formers) {
      if ((await connectPlayer(w.deps, { ...former, turn: 1 }, null)).ok)
        accepted.push(`connect ${when}`);
      if ((await runPlayerReport(w.deps, former, () => {})).ok) accepted.push(`report ${when}`);
    }
  };
  let isAsked = false;
  const askAgain = async (s: Confirmation) => {
    if (isAsked) return;
    isAsked = true;
    answers.push(await unpair(s));
    await tryFormer("after the change");
  };

  let changing: Promise<unknown> = Promise.resolve();
  /** Asks for the change, and goes on once the closing has seen that there is no room yet. */
  const changeMeanwhile = async () => {
    const s = confirm(w);
    await new Promise<void>((hasLooked) => {
      let uses = 0;
      const deps = w.with({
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
      });
      changing = unpair(s, deps).catch(async (error: unknown) => {
        answers.push(String(error));
        await askAgain(s);
      });
    });
  };
  let isFirst = true;
  const slow = w.with({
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
  });
  const starting: ReturnType<typeof startRoom> = w.start(owner, slow);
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
});

test("nothing left over from before an unpairing touches the next room", async () => {
  const s = await confirmed();
  const { world: w, p, former } = s;
  expect(await unpair(s)).toEqual({ ok: true });
  await paired(w, second);
  const started = await w.start();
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
  expect(await connectPlayer(w.deps, { ...intruder, turn: 1 }, null)).toEqual(refused);
  expect(await unpair(s)).toEqual(stale);
  await wakeRoom(w.deps, p.room);
  await w.advance(CLEANUP_RETRY_MS);

  expect(w.rooms).toEqual(before);
  expect(places(w).map((place) => place.id)).toEqual([next.room]);
});
test("unpairs without a room", async () => {
  const w = await paired();
  const seen = w.seen();
  expect(await unpairPlayer(w.deps, owner.id, seen)).toEqual({ ok: true });
  expect(await routePlayer(w.deps, speaker)).toBe("unpaired");
  expect(await readSpeakers(w.deps, owner.id)).toEqual([]);
  expect(w.count.roomReads).toBe(0);
  expect(w.notices).toEqual([{ player: speaker, notice: { type: "get-pairing-code" } }]);
});
test("unpairing gives back the place of a room that was still starting", async () => {
  const w = await paired();
  w.steps = 0;
  w.stopAfter = 1; // reserved, not yet created
  await w.start();
  w.stopAfter = Number.POSITIVE_INFINITY;
  expect(w.seen().room).not.toBeNull();
  const seen = { pairing: w.pairing(), room: null }; // Home is not told of it
  expect(await unpairPlayer(w.deps, owner.id, seen)).toEqual({ ok: true });
  expect(places(w)).toEqual([]);
  expect(w.registry.starting).toEqual([]);
});
test("another person cannot use the owner's confirmation", async () => {
  const s = await confirmed();
  const { world: w } = s;
  expect(await unpairPlayer(w.deps, ann.id, s.seen)).toEqual(stale);
  expect(await isAccepted(w, s.former)).toBe(true);
});

test("unpairing one player leaves the room of another", async () => {
  const p = await party();
  const w = p.world;
  await paired(w, second);
  const other = w.pairing(owner, second);
  expect(await unpairPlayer(w.deps, owner.id, { pairing: other, room: null })).toEqual({
    ok: true,
  });
  expect(await routePlayer(w.deps, second)).toBe("unpaired");
  expect(await isAccepted(w, p.player())).toBe(true);
  expect(places(w).map((place) => place.id)).toEqual([p.room]);
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ pairing: w.pairing() }]);
});

test("unpairing deletes the room that was shown, and not its next sleep or waking", async () => {
  const p = await party();
  const w = p.world;
  const pairing = w.pairing();
  const ask = (turn: number) =>
    unpairPlayer(w.deps, owner.id, { pairing, room: { id: p.room, turn } });
  await w.advance(72 * HOUR);
  expect(await ask(1)).toEqual(stale);
  expect(await unpairPlayer(w.deps, owner.id, { pairing, room: null })).toEqual(stale);

  const wakes = { id: p.room, turn: 2 };
  expect(await startRoom(w.deps, owner, { pairing, wakes, sleeps: null })).toMatchObject({
    ok: true,
  });
  expect(await ask(2)).toEqual(stale);
  await w.advance(72 * HOUR);
  expect(await ask(2)).toEqual(stale);
  expect(p.turn).toBe(4);

  expect(await ask(4)).toEqual({ ok: true });
  expect(w.rooms.size).toBe(0);
  expect(w.registry.registry.openRooms).toEqual({ rooms: [], sleeping: [] });
  expect(await routePlayer(w.deps, speaker)).toBe("unpaired");
});
