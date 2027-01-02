import { expect, test } from "vitest";
import { roomId } from "../../src/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "../../src/domain/limits.ts";
import { changeRegistry } from "../../src/usecases/change-registry.ts";
import { closeRoom } from "../../src/usecases/close-room.ts";
import { endRoom } from "../../src/usecases/end-room.ts";
import { finishClosing } from "../../src/usecases/finish-closing.ts";
import { readPairing } from "../../src/usecases/read-pairing.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { HOUR } from "../domain/builders.ts";
import {
  ann,
  atEveryStop,
  isAccepted,
  owner,
  type Party,
  PLAYER,
  party,
  type World,
} from "./world.ts";

function places(w: World) {
  return w.registry.registry.openRooms.rooms;
}

/** A room that has ended while its place could not be freed. */
async function closing(): Promise<Party> {
  const p = await party();
  p.world.failNext = "registry.change";
  await endRoom(p.world.deps, p.from(owner.id));
  return p;
}

test("an ending stopped anywhere is finished by saved wake-ups alone", async () => {
  const setUp = async () => {
    const p = await party();
    return { world: p.world, p, former: p.player() };
  };
  const end = ({ world, p }: Awaited<ReturnType<typeof setUp>>) =>
    endRoom(world.deps, p.from(owner.id));
  const stops = await atEveryStop(setUp, end, async ({ world: w, p, former }) => {
    const hasBegun = w.rooms.get(p.room)?.record.isClosing !== false;
    expect(await isAccepted(w, former)).toBe(!hasBegun);
    await w.advance(CLEANUP_RETRY_MS);
    expect(w.rooms.has(p.room)).toBe(!hasBegun);
    expect(w.registry.registry.openRooms.rooms).toHaveLength(hasBegun ? 0 : 1);
  });
  expect(stops).toBeGreaterThanOrEqual(3);
});
test("refuses everything while closing and tells the speaker to stop", async () => {
  const p = await party();
  const w = p.world;
  w.failNext = "registry.change";
  expect(await endRoom(w.deps, p.from(owner.id))).toEqual({ ok: true });
  expect(w.record(p.room).isClosing).toBe(true);
  expect(w.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
  expect(await setVolume(w.deps, p.from(owner.id), 10)).toEqual({
    ok: false,
    reason: "room-ended",
  });
});
test("an expired room frees its place", async () => {
  const p = await party();
  await p.world.advance(72 * HOUR);
  expect(p.world.rooms.size).toBe(0);
  expect(p.world.registry.registry.openRooms.rooms).toEqual([]);
  expect(p.world.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
});

test("a guest cannot end the room", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  expect(await endRoom(w.deps, p.from(ann.id))).toEqual({ ok: false, reason: "forbidden" });
  expect(w.record(p.room).isClosing).toBe(false);
  expect(places(w)).toHaveLength(1);
});
test("the pairing survives the end of the room", async () => {
  const p = await party();
  const { pairing } = p.player();
  await endRoom(p.world.deps, p.from(owner.id));
  expect(await readPairing(p.world.deps, owner.id)).toEqual({ pairing, room: null });
});
test("wake-ups go on through several failed retries until the ending is finished", async () => {
  const p = await closing();
  const w = p.world;
  for (let retry = 0; retry < 3; retry++) {
    w.failNext = "registry.change";
    await w.advance(CLEANUP_RETRY_MS);
    expect(w.failNext).toBeNull();
    expect(w.record(p.room).isClosing).toBe(true);
    expect(places(w)).toHaveLength(1);
  }
  w.failNext = "room.remove";
  await w.advance(CLEANUP_RETRY_MS);
  expect(w.rooms.has(p.room)).toBe(true);
  expect(places(w)).toEqual([]);
  await w.advance(CLEANUP_RETRY_MS);
  expect(w.rooms.size).toBe(0);
});
test("any event in a closing room repeats the cleanup before it is answered", async () => {
  const p = await closing();
  const w = p.world;
  expect(await setVolume(w.deps, p.from(owner.id), 10)).toEqual({
    ok: false,
    reason: "room-ended",
  });
  expect(w.rooms.size).toBe(0);
  expect(places(w)).toEqual([]);
});

test("the record and its wake-up outlive the place", async () => {
  const p = await party();
  const w = p.world;
  w.failNext = "registry.change";
  await expect(finishClosing(w.deps, p.room)).rejects.toThrow();
  expect(w.rooms.has(p.room)).toBe(true);
  w.failNext = "room.remove";
  await expect(finishClosing(w.deps, p.room)).rejects.toThrow();
  expect(places(w)).toEqual([]);
  expect(w.rooms.get(p.room)?.wakeAt).toEqual(expect.any(Number));
});
test("finishing again is harmless and forgets only this room's start", async () => {
  const p = await party();
  const w = p.world;
  const other = roomId("room-2");
  await changeRegistry(w.deps, ({ starting, now }) => {
    starting.set(p.room, now);
    starting.set(other, now);
  });
  await finishClosing(w.deps, p.room);
  await finishClosing(w.deps, p.room);
  expect(w.registry.starting).toEqual([[other, w.now]]);
});

test("the service ends a room that is live, closing or already gone", async () => {
  const gone = await party();
  gone.world.rooms.clear();
  for (const p of [await party(), await closing(), gone]) {
    await closeRoom(p.world.deps, p.room);
    expect(p.world.rooms.size).toBe(0);
    expect(places(p.world)).toEqual([]);
  }
  expect(gone.world.sent.filter(({ message }) => message.type === "room-ended")).toEqual([]);
});
test("the service ending a room tells the speaker to stop", async () => {
  const p = await party();
  await closeRoom(p.world.deps, p.room);
  expect(p.world.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
});
test("the service is told when an ending was stopped anywhere", async () => {
  const setUp = async () => {
    const p = await party();
    return { world: p.world, p, isClosed: false };
  };
  const close = async (state: Awaited<ReturnType<typeof setUp>>) => {
    await closeRoom(state.world.deps, state.p.room);
    state.isClosed = true;
  };
  let closed = 0;
  await atEveryStop(setUp, close, async ({ isClosed }) => {
    if (isClosed) closed++;
  });
  expect(closed).toBe(1); // only the run that was not stopped
});
test("one failed cleanup is made good before the service is answered", async () => {
  const p = await party();
  p.world.failNext = "registry.change";
  await closeRoom(p.world.deps, p.room);
  expect(p.world.rooms.size).toBe(0);
  expect(places(p.world)).toEqual([]);
});

test("closing is not reported as done while the place cannot be released", async () => {
  const p = await party();
  p.world.isRegistryDown = true;
  await expect(closeRoom(p.world.deps, p.room)).rejects.toThrow();
  p.world.isRegistryDown = false;
  expect(p.world.record(p.room).isClosing).toBe(true);
  await p.world.advance(CLEANUP_RETRY_MS);
  expect(p.world.rooms.has(p.room)).toBe(false);
});
