import { expect, test } from "vitest";
import { type PlayerId, personId, playerId, type RoomId, roomId } from "../../src/domain/ids.ts";
import {
  CLEANUP_RETRY_MS,
  CODE_ATTEMPTS,
  MAX_OPEN_ROOMS,
  PAIRING_CODE_LENGTH,
} from "../../src/domain/limits.ts";
import type { Seen } from "../../src/domain/open-rooms.ts";
import { changeRegistry } from "../../src/usecases/change-registry.ts";
import { closeRoom } from "../../src/usecases/close-room.ts";
import { endRoom } from "../../src/usecases/end-room.ts";
import { finishClosing } from "../../src/usecases/finish-closing.ts";
import type { Deps } from "../../src/usecases/messages.ts";
import { readSpeakers } from "../../src/usecases/read-speakers.ts";
import { settleStart } from "../../src/usecases/settle-start.ts";
import { startRoom } from "../../src/usecases/start-room.ts";
import { wakeRegistry } from "../../src/usecases/wake-registry.ts";
import { HOUR, SECOND } from "../domain/builders.ts";
import {
  ann,
  atEveryStop,
  ben,
  owner,
  PLAYER,
  paired,
  party,
  speaker,
  typed,
  type World,
} from "./world.ts";

const startFailed = { ok: false, reason: "start-failed" };

function places(w: World) {
  return w.registry.registry.openRooms.rooms;
}

const second = playerId("speaker-2");

const DAY = 24 * HOUR;
const stale = { ok: false, reason: "stale-confirmation" };

function sleepers(w: World) {
  return w.registry.registry.openRooms.sleeping;
}

/** The room on the first speaker, and a second speaker that is waiting. */
async function switchable() {
  const p = await party();
  await paired(p.world, second);
  return { world: p.world, p, room: p.room, seen: p.seen };
}

function startOn(w: World, player: PlayerId, sleeps: Seen | null, deps: Deps = w.deps) {
  const pairing = w.pairing(owner, player);
  return startRoom(deps, owner, { pairing, wakes: null, sleeps });
}

async function started(w: World): Promise<RoomId> {
  const result = await w.start();
  if (!result.ok) throw new Error(result.reason);
  return result.room;
}

const paired2 = async () => ({ world: await paired() });

function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error("Promise was not created");
  };
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** A world where the owner's room is reserved, and the process stopped before creating it. */
async function reserved() {
  const w = await paired();
  w.steps = 0;
  w.stopAfter = 1;
  expect(await w.start()).toEqual(startFailed);
  w.stopAfter = Number.POSITIVE_INFINITY;
  const place = places(w)[0];
  if (place === undefined) throw new Error("nothing reserved");
  return { w, room: place.id };
}

/** Lets something else happen just before the first change this store is asked for. */
function overtaken(w: World, store: "rooms" | "registry", other: () => Promise<unknown>): Deps {
  let isFirst = true;
  const overtake = async () => {
    if (!isFirst) return;
    isFirst = false;
    await other();
  };
  const { rooms, registry } = w.deps;
  if (store === "registry") {
    return w.with({
      registry: {
        change: async (apply) => {
          await overtake();
          return registry.change(apply);
        },
      },
    });
  }
  return w.with({
    rooms: {
      ...rooms,
      change: async (id, apply) => {
        await overtake();
        return rooms.change(id, apply);
      },
    },
  });
}

/** Every byte of the n-th draw is the n-th value; the last value repeats. */
function drawing(w: World, ...values: number[]): { deps: Deps; draws: () => number } {
  let draws = 0;
  const randomBytes = () =>
    new Uint8Array(PAIRING_CODE_LENGTH).fill(values[draws++] ?? values.at(-1) ?? 0);
  return { deps: { ...w.deps, randomBytes }, draws: () => draws };
}

test("starts one room, sends the waiting speaker there and plays nothing before it arrives", async () => {
  const w = await paired();
  const first = await w.start();
  if (!first.ok) throw new Error(first.reason);
  expect(await w.start()).toEqual(first);
  expect(w.notices).toEqual([
    { player: speaker, notice: { type: "go-to-room", room: first.room } },
  ]);
  expect(w.record(first.room)).toMatchObject({ player: null, room: { playerLostAt: w.now } });
  expect(w.rooms.get(first.room)?.log.map((entry) => entry.event.type)).toEqual(["joined"]);
  await w.advance(72 * HOUR);
  expect(w.record(first.room).turn).toBe(2);
});
test("a start stopped anywhere ends usable or gone, never half way", async () => {
  const setUp = async () => ({ world: await paired() });
  await atEveryStop(
    setUp,
    ({ world }) => world.start(),
    async ({ world: w }) => {
      await w.advance(CLEANUP_RETRY_MS);
      expect(w.registry.starting).toEqual([]);
      expect([...w.rooms.keys()]).toEqual(
        w.registry.registry.openRooms.rooms.map((room) => room.id),
      );
      expect(await w.start()).toMatchObject({ ok: true });
      expect(w.rooms.size).toBe(1);
    },
  );
});
test("a lost answer to creating a room still ends with one usable room or none", async () => {
  await atEveryStop(
    paired2,
    ({ world }) => world.start(),
    async ({ world }) => {
      await world.advance(CLEANUP_RETRY_MS);
      expect(world.rooms.size).toBe(world.registry.registry.openRooms.rooms.length);
      const again = await world.start();
      expect(again).toMatchObject({ ok: true });
      expect(world.rooms.size).toBe(1);
    },
  );
});
test("starting again never leads back to a room that has ended", async () => {
  const ending = await party();
  ending.world.failNext = "registry.change";
  await endRoom(ending.world.deps, ending.from(owner.id));
  const expired = await party();
  expired.world.now += 720 * HOUR;
  for (const p of [ending, expired]) {
    const again = await p.world.start();
    if (!again.ok) throw new Error(again.reason);
    expect(again.room).not.toBe(p.room);
    await p.world.advance(CLEANUP_RETRY_MS);
    expect([...p.world.rooms.keys()]).toEqual([again.room]);
  }
});
test("a busy Registry cannot postpone finishing a start", async () => {
  const w = await paired();
  w.steps = 0;
  w.stopAfter = 1;
  await w.start().catch(() => undefined);
  w.stopAfter = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 4; i++) {
    await w.advance(10 * SECOND);
    await readSpeakers(w.deps, owner.id);
  }
  expect(w.registry.registry.openRooms.rooms).toEqual([]);
});

/** One place left, and two owners who can take it. */
async function almostFull(): Promise<World> {
  const w = await paired();
  await paired(w, playerId("speaker-2"), ann);
  for (let i = 1; i < MAX_OPEN_ROOMS; i++) {
    const other = { id: personId(`sub-${i}`), name: `Owner ${i}`, picture: null };
    await paired(w, playerId(`other-speaker-${i}`), other);
    expect(await w.start(other)).toMatchObject({ ok: true });
  }
  return w;
}

test("two owners asking together for the last place get one room and one refusal", async () => {
  const w = await almostFull();
  const outcomes = await Promise.all([w.start(), w.start(ann)]);
  expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
  expect(outcomes).toContainEqual({ ok: false, reason: "service-full" });
  expect(places(w)).toHaveLength(MAX_OPEN_ROOMS);
  expect(w.rooms.size).toBe(MAX_OPEN_ROOMS);
});
test("a place freed by an ended room can be taken", async () => {
  const w = await almostFull();
  const last = await w.start();
  if (!last.ok) throw new Error(last.reason);
  expect(await w.start(ann)).toEqual({ ok: false, reason: "service-full" });
  await closeRoom(w.deps, { id: last.room, turn: 1 });
  expect(await w.start(ann)).toMatchObject({ ok: true });
});
test("refuses an owner without a player, or whose player is offline, without a write", async () => {
  const w = await paired();
  w.online.delete(speaker);
  const { registryWrites } = w.count;
  expect(await w.start(ben)).toEqual({ ok: false, reason: "no-such-speaker" });
  expect(await w.start()).toEqual({ ok: false, reason: "player-offline" });
  expect(w.count).toMatchObject({ registryWrites, roomWrites: 0 });
  expect(w.registryWakeAt).toBeNull();
});
test("retries with new bytes a code another room holds", async () => {
  const w = await paired();
  await paired(w, playerId("speaker-2"), ann);
  await w.start(ann, drawing(w, 0).deps);
  const second = drawing(w, 0, 1);
  expect(await w.start(owner, second.deps)).toMatchObject({ ok: true });
  expect(second.draws()).toBe(2);
  expect(new Set(places(w).map((place) => place.code)).size).toBe(2);
});
test("gives up after five codes that are all taken, writing nothing", async () => {
  const w = await paired();
  await paired(w, playerId("speaker-2"), ann);
  await w.start(ann, drawing(w, 0).deps);
  const { registryWrites } = w.count;
  const taken = drawing(w, 0);
  expect(await w.start(owner, taken.deps)).toEqual(startFailed);
  expect(taken.draws()).toBe(CODE_ATTEMPTS);
  expect(w.count.registryWrites).toBe(registryWrites);
});
test("a place released while the room was being created ends that room, and the owner gets another", async () => {
  const w = await paired();
  const released: RoomId[] = [];
  const deps = overtaken(w, "rooms", async () => {
    for (const { id } of places(w)) {
      await finishClosing(w.deps, id);
      released.push(id);
    }
  });
  const started = await w.start(owner, deps);
  if (!started.ok) throw new Error(started.reason);
  expect(released).toHaveLength(1);
  expect(released).not.toContain(started.room);
  expect(w.count.roomWrites).toBeGreaterThan(2); // the lost room really was created, then ended
  expect([...w.rooms.keys()]).toEqual([started.room]);
  expect(places(w).map((place) => place.id)).toEqual([started.room]);
  expect(w.notices).toEqual([
    { player: speaker, notice: { type: "go-to-room", room: started.room } },
  ]);
});
test("closing removes a room created after the first look before its creator continues", async () => {
  const w = await paired();
  const { rooms, registry } = w.deps;
  const creating = deferred<RoomId>();
  const mayCreate = deferred<void>();
  const created = deferred<void>();
  const mayContinue = deferred<void>();
  let isFirst = true;
  const creator = w.with({
    rooms: {
      ...rooms,
      change: async (id, apply) => {
        if (!isFirst) return rooms.change(id, apply);
        isFirst = false;
        creating.resolve(id);
        await mayCreate.promise;
        const reply = await rooms.change(id, apply);
        created.resolve();
        await mayContinue.promise;
        return reply;
      },
    },
  });
  const starting = w.start(owner, creator);
  const room = await creating.promise;
  let wasClosingWhenRemoved: boolean | undefined;
  const closer = w.with({
    registry: {
      change: async (apply) => {
        mayCreate.resolve();
        await created.promise;
        return registry.change(apply);
      },
    },
    rooms: {
      ...rooms,
      remove: async (id) => {
        wasClosingWhenRemoved = w.record(id).isClosing;
        await rooms.remove(id);
      },
    },
  });
  try {
    await closeRoom(closer, { id: room, turn: 1 });
    expect(w.rooms.has(room)).toBe(false);
    expect(wasClosingWhenRemoved).toBe(true);
  } finally {
    mayCreate.resolve();
    mayContinue.resolve();
    await starting;
  }
});
test("settling on an old reading leaves a room published meanwhile its place", async () => {
  const w = await paired();
  let settling: Promise<boolean> | null = null;
  // The settling reads "no room" just before the room is created, and goes on once it is published.
  const readFirst = () =>
    new Promise<void>((hasRead) => {
      const late = overtaken(w, "registry", () => {
        hasRead();
        return starting;
      });
      settling = settleStart(late, { id: places(w)[0]?.id ?? roomId("none"), turn: 1 });
    });
  const starting: ReturnType<typeof startRoom> = w.start(owner, overtaken(w, "rooms", readFirst));
  const started = await starting;
  if (!started.ok) throw new Error(started.reason);
  expect(await settling).toBe(false); // it did read "no room"
  expect(places(w).map((place) => place.id)).toEqual([started.room]);
  expect(w.record(started.room).isClosing).toBe(false);
  expect(await w.start()).toEqual(started);
});
test("two overlapping starts lead to one room even if the first creates its room late", async () => {
  const w = await paired();
  const second: Awaited<ReturnType<typeof startRoom>>[] = [];
  const deps = overtaken(w, "rooms", async () => {
    second.push(await w.start());
  });
  const first = await w.start(owner, deps);
  if (!first.ok) throw new Error(first.reason);
  expect(second).toEqual([first]);
  await w.advance(CLEANUP_RETRY_MS);
  expect([...w.rooms.keys()]).toEqual([first.room]);
  expect(places(w).map((place) => place.id)).toEqual([first.room]);
  expect(w.registry.starting).toEqual([]);
  expect(await w.start()).toEqual(first);
});
test("a speaker that cannot be told still leaves the owner a room", async () => {
  const w = await paired();
  const send = () => Promise.reject(new Error("Cannot reach the speaker"));
  const deps = { ...w.deps, players: { ...w.deps.players, send } };
  const started = await w.start(owner, deps);
  expect(started).toMatchObject({ ok: true });
  expect(await w.start()).toEqual(started);
});
test("finishing the old room again leaves the new one alone", async () => {
  const p = await party();
  const w = p.world;
  await endRoom(w.deps, p.from(owner.id));
  const next = await w.start();
  if (!next.ok) throw new Error(next.reason);
  await finishClosing(w.deps, p.room);
  expect(places(w).map((place) => place.id)).toEqual([next.room]);
  expect([...w.rooms.keys()]).toEqual([next.room]);
});

test("the owner is a member who is not here yet, in a room bound to the pairing", async () => {
  const w = await paired();
  const started = await w.start();
  if (!started.ok) throw new Error(started.reason);
  expect(w.record(started.room)).toMatchObject({
    pairing: w.pairing(),
    hasHadPlayer: false,
    logCount: 1,
    room: { members: { members: [{ id: owner.id, role: "owner", isHere: false }] } },
  });
});
test("a room that cannot be created gives its place back at once", async () => {
  const w = await paired();
  w.failNext = "room.change";
  expect(await w.start()).toEqual(startFailed);
  expect(places(w)).toEqual([]);
  expect(w.registry.starting).toEqual([]);
  expect(w.registryWakeAt).toBeNull();
});
test("starting again after a stop before the room was created takes a new room", async () => {
  const { w, room } = await reserved();
  const again = await w.start();
  if (!again.ok) throw new Error(again.reason);
  expect(again.room).not.toBe(room);
  expect(places(w).map((place) => place.id)).toEqual([again.room]);
  expect(w.registry.starting).toEqual([]);
});
test("continuing a start leaves a room already created, and its wake-up, as they are", async () => {
  const w = await paired();
  w.steps = 0;
  w.stopAfter = 3;
  expect(await w.start()).toEqual(startFailed);
  const [created] = [...w.rooms.values()];
  const { roomWrites } = w.count;
  w.now += SECOND;
  w.steps = 0;
  w.stopAfter = 5; // only telling its name and publishing it are left
  expect(await w.start()).toMatchObject({ ok: true });
  expect(w.count.roomWrites).toBe(roomWrites);
  expect([...w.rooms.values()]).toEqual([created]);
  expect(created?.wakeAt).toBe(w.now - SECOND + 3 * HOUR); // when the auto queue rests
});
test("a place whose room is already gone does not stop its owner from starting", async () => {
  const p = await party();
  const w = p.world;
  w.rooms.clear();
  const next = await w.start();
  if (!next.ok) throw new Error(next.reason);
  expect(next.room).not.toBe(p.room);
  expect(places(w).map((place) => place.id)).toEqual([next.room]);
});
test("two starts by one owner at the same moment give one room", async () => {
  const w = await paired();
  const [one, two] = await Promise.all([w.start(), w.start()]);
  expect(one).toMatchObject({ ok: true });
  expect(two).toEqual(one);
  expect(w.rooms.size).toBe(1);
  expect([...w.rooms.values()][0]?.log).toHaveLength(1);
});
test("a room created but not published is published by the saved wake-up alone", async () => {
  const w = await paired();
  w.steps = 0;
  w.stopAfter = 3;
  expect(await w.start()).toEqual(startFailed);
  w.stopAfter = Number.POSITIVE_INFINITY;
  const [room] = w.rooms.keys();
  const wakeAt = w.rooms.values().next().value?.wakeAt;
  await w.advance(CLEANUP_RETRY_MS);
  expect(w.registry.starting).toEqual([]);
  expect(w.notices).toEqual([{ player: speaker, notice: { type: "go-to-room", room } }]);
  expect(w.rooms.values().next().value?.wakeAt).toBe(wakeAt);
});
test("an old room that cannot be closed fails the start and is finished later", async () => {
  const p = await party();
  const w = p.world;
  w.now += 720 * HOUR;
  w.steps = 0;
  w.stopAfter = 2; // the room is saved as closing, and nothing after that
  expect(await w.start()).toEqual(startFailed);
  w.stopAfter = Number.POSITIVE_INFINITY;
  await w.advance(CLEANUP_RETRY_MS);
  expect(w.rooms.size).toBe(0);
  expect(places(w)).toEqual([]);
});
test("one start that cannot be settled does not hold up another, and is tried again", async () => {
  const w = await paired();
  await changeRegistry(w.deps, ({ registry, starting, now }) => {
    const place = {
      id: roomId("room-1"),
      code: typed("ABC234"),
      ownerId: owner.id,
      playerId: speaker,
      turn: 1,
    };
    registry.startRoom(place, true, null);
    starting.set(place.id, now);
    starting.set(roomId("room-2"), now);
    starting.set(roomId("later"), now + 1);
  });
  w.failNext = "room.change";
  await wakeRegistry(w.deps);
  const later = [roomId("later"), w.now + 1];
  expect(w.registry.starting).toEqual([[roomId("room-1"), w.now + CLEANUP_RETRY_MS], later]);
  expect(places(w)).toHaveLength(1);
  await w.advance(CLEANUP_RETRY_MS);
  expect(w.registry.starting).toEqual([]);
  expect(places(w)).toEqual([]);
});

test("each speaker is told as waiting, away or in a room, without a write", async () => {
  const w = await paired(await paired(), second);
  const [one, two] = [w.pairing(), w.pairing(owner, second)];
  const mine = () => readSpeakers(w.deps, owner.id);
  const waiting = { name: null, isWaiting: true, room: null, sleeping: null };
  const { registryWrites } = w.count;
  expect(await mine()).toEqual([
    { ...waiting, pairing: one },
    { ...waiting, pairing: two },
  ]);
  w.online.delete(second);
  expect(await mine()).toMatchObject([{ isWaiting: true }, { isWaiting: false, room: null }]);
  expect(w.count.registryWrites).toBe(registryWrites);

  const room = await started(w);
  const { code } = w.record(room).room;
  expect(await mine()).toMatchObject([
    { isWaiting: false, room: { id: room, code } },
    { isWaiting: false, room: null },
  ]);
});
test("a room still starting is not told to Home as open", async () => {
  const { w } = await reserved();
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ isWaiting: false, room: null }]);
});

test("an owner has several players, and each stays paired", async () => {
  const p = await switchable();
  const { world: w, seen } = p;
  expect(await startOn(w, second, seen)).toMatchObject({ ok: true });
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([
    { pairing: w.pairing(), isWaiting: true, room: null },
    { pairing: w.pairing(owner, second), room: { id: places(w)[0]?.id } },
  ]);
});
test("starting another player puts the named room to sleep first", async () => {
  const p = await switchable();
  const { world: w } = p;
  const next = await startOn(w, second, p.seen);
  if (!next.ok) throw new Error(next.reason);
  expect(w.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
  expect([...w.rooms.keys()]).toEqual([p.room, next.room]);
  expect(places(w)).toMatchObject([{ id: next.room, playerId: second }]);
  expect(sleepers(w)).toMatchObject([{ id: p.room, turn: 2 }]);
  expect(w.record(next.room).pairing).toBe(w.pairing(owner, second));
  expect(w.notices.at(-1)).toEqual({
    player: second,
    notice: { type: "go-to-room", room: next.room },
  });
});
test("a room that was not named, or is in another turn, is not put to sleep", async () => {
  const { world: w, room } = await switchable();
  const before = structuredClone(w.rooms);
  expect(await startOn(w, second, null)).toEqual({ ok: false, reason: "other-room-open" });
  for (const sleeps of [
    { id: roomId("an-earlier-room"), turn: 1 },
    { id: room, turn: 2 },
    { id: room, turn: 3 },
  ]) {
    expect(await startOn(w, second, sleeps)).toEqual(stale);
  }
  expect(places(w).map(({ id }) => id)).toEqual([room]);
  expect(w.rooms).toEqual(before);
});
test("starting another player that is offline puts nothing to sleep", async () => {
  const { world: w, p, seen } = await switchable();
  w.online.delete(second);
  expect(await startOn(w, second, seen)).toEqual({ ok: false, reason: "player-offline" });
  expect(p.turn).toBe(1);
});
test("a room that has ended by itself does not need to be named", async () => {
  const { world: w, room } = await switchable();
  w.now += 720 * HOUR;
  expect(await startOn(w, second, null)).toMatchObject({ ok: true });
  expect(w.rooms.has(room)).toBe(false);
});
test("a room still starting on another player is settled, then asked about", async () => {
  const w = await paired(await paired(), second);
  w.steps = 0;
  w.stopAfter = 3; // created, not yet published
  await w.start();
  w.stopAfter = Number.POSITIVE_INFINITY;
  const [room] = w.rooms.keys();
  expect(await startOn(w, second, null)).toEqual({ ok: false, reason: "other-room-open" });
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ room: { id: room } }, {}]);
});
test("a switch whose second half fails leaves the first room asleep, and says both", async () => {
  const afterSleep = { ok: false, reason: "start-failed-after-sleep" };
  const uncreated = await switchable();
  const offline = await switchable();
  for (const { world: w, p, seen, change } of [
    { ...uncreated, change: (w: World) => (w.failNext = "room.change") },
    { ...offline, change: (w: World) => w.online.delete(second) },
  ]) {
    const { roomSteps } = w.deps;
    const deps = w.with({
      roomSteps: {
        ...roomSteps,
        sleep: async (room) => {
          const answer = await roomSteps.sleep(room);
          change(w);
          return answer;
        },
      },
    });
    expect(await startOn(w, second, seen, deps)).toEqual(afterSleep);
    expect([...w.rooms.keys()]).toEqual([p.room]);
    expect(p.turn).toBe(2);
    expect(places(w)).toEqual([]);
    expect(sleepers(w)).toMatchObject([{ id: p.room, turn: 2 }]);
    w.online.add(second);
    expect(await readSpeakers(w.deps, owner.id)).toMatchObject([
      { isWaiting: true },
      { isWaiting: true },
    ]);
    expect(await startOn(w, second, null)).toMatchObject({ ok: true });
  }
});
test("switching, stopped anywhere, settles by saved wake-ups alone and loses no room", async () => {
  const stops = await atEveryStop(
    switchable,
    async ({ world, seen }) => {
      // Only a start that is known to have failed may say so.
      expect(await startOn(world, second, seen)).toMatchObject({ ok: true });
    },
    async ({ world: w, p }) => {
      await w.advance(2 * CLEANUP_RETRY_MS);
      expect(w.registry.starting).toEqual([]);
      expect(w.registry.telling).toBeUndefined();
      expect(w.registry.registry.pairings.paired).toHaveLength(2);
      // The first room is as it was or asleep, and the Registry says the same.
      expect([1, 2]).toContain(p.turn);
      const here = { id: p.room, turn: p.turn };
      expect(p.turn === 1 ? places(w) : sleepers(w)).toMatchObject([here]);
      const next = places(w).find(({ playerId: on }) => on === second);
      expect([...w.rooms.keys()]).toEqual(next ? [p.room, next.id] : [p.room]);

      const again = await startOn(w, second, p.turn === 1 ? p.seen : null);
      if (!again.ok) throw new Error(again.reason);
      if (next !== undefined) expect(again.room).toBe(next.id);
      expect(places(w)).toMatchObject([{ id: again.room, playerId: second }]);
      expect(sleepers(w)).toMatchObject([{ id: p.room, turn: 2 }]);
    },
  );
  expect(stops).toBeGreaterThan(5);
});
test("agreeing after the named room has fallen asleep by itself, or is gone, starts nothing", async () => {
  for (const [away, left] of [
    [3 * DAY, [{ turn: 2 }]],
    [30 * DAY, []],
  ] as const) {
    for (const isNoticed of [true, false]) {
      const { world: w, seen } = await switchable();
      if (isNoticed) await w.advance(away);
      else w.now += away;
      expect(await startOn(w, second, seen)).toEqual(stale);
      await w.advance(CLEANUP_RETRY_MS);
      expect(places(w)).toEqual([]);
      expect(sleepers(w)).toMatchObject(left);
      expect(w.rooms.size).toBe(left.length);
    }
  }
});
test("a room that nobody has noticed asleep does not stand in the way", async () => {
  const { world: w, p } = await switchable();
  w.now += 3 * DAY;
  expect(await startOn(w, second, null)).toMatchObject({ ok: true });
  expect(sleepers(w)).toMatchObject([{ id: p.room, turn: 2 }]);
});
test("a start that never finished does not become a sleeping room", async () => {
  for (const stopAfter of [1, 2]) {
    const w = await paired();
    w.steps = 0;
    w.stopAfter = stopAfter;
    await w.start();
    w.stopAfter = Number.POSITIVE_INFINITY;
    expect(places(w)).toHaveLength(1);
    await w.advance(CLEANUP_RETRY_MS);
    expect([...places(w), ...sleepers(w), ...w.registry.starting, ...w.rooms]).toEqual([]);
  }
});
test("a start stopped before the speaker was told tells it by the saved wake-up alone", async () => {
  const stops = await atEveryStop(
    paired2,
    ({ world }) => world.start(),
    async ({ world: w }) => {
      await w.advance(2 * CLEANUP_RETRY_MS);
      const [place] = places(w);
      const notice = { type: "go-to-room", room: place?.id };
      if (place !== undefined) expect(w.notices).toContainEqual({ player: speaker, notice });
      expect(w.registry.telling).toBeUndefined();
      expect(w.registryWakeAt).toBeNull();
    },
  );
  expect(stops).toBeGreaterThan(5);
});

test("a bug in a stopped run is not mistaken for the stop", async () => {
  const act = async ({ world }: { world: World }) => {
    await world.start().catch(() => {
      throw new Error("a bug");
    });
  };
  const run = atEveryStop(
    async () => ({ world: await paired() }),
    act,
    async () => {},
  );
  await expect(run).rejects.toThrow("a bug");
});
