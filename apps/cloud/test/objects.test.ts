import {
  evictDurableObject,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { connectionId } from "@lmq/core/domain/ids.ts";
import { CLEANUP_RETRY_MS, LOG_ENTRIES_KEPT, MAX_OPEN_ROOMS } from "@lmq/core/domain/limits.ts";
import { parseVideoId } from "@lmq/core/domain/song.ts";
import { closeRoom } from "@lmq/core/usecases/close-room.ts";
import { saveAndSendRoomEvent } from "@lmq/core/usecases/save-room-event.ts";
import { startRoom } from "@lmq/core/usecases/start-room.ts";
import { afterEach, expect, test, vi } from "vitest";
import { RegistryObject } from "../src/registry-object.ts";
import { createRegistryStorage } from "../src/registry-storage.ts";
import { createRoomStorage } from "../src/room-storage.ts";
import {
  newRoom,
  pair,
  profile,
  registry,
  room,
  roomDeps,
  savedRegistry,
  savedRoom,
  withRegistry,
} from "./objects.ts";

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

test("a room saved before this version opens again", async () => {
  const input = newRoom("before-totals");
  const { id } = input.place;
  const stub = room(id);
  await stub.create(input);
  await runInDurableObject(stub, (_object, { storage }) => {
    const record = createRoomStorage(storage).load();
    if (record === null) throw new Error("No room to rewrite");
    const { keptTotals: _, ...voting } = record.room.voting;
    const older = { ...record, room: { ...record.room, voting } };
    storage.sql.exec(
      "INSERT OR REPLACE INTO room (one, record) VALUES (1, ?)",
      JSON.stringify(older),
    );
  });
  await evictDurableObject(stub);
  expect((await savedRoom(id)).record?.room.id).toBe(id);
});

test("a room saved before tried songs were kept still loads", async () => {
  const input = newRoom("before-tried-seeds");
  const { id } = input.place;
  const stub = room(id);
  await stub.create(input);
  const seed = parseVideoId("triedseed01");
  if (seed === null) throw new Error("Bad fixture video");
  await runInDurableObject(stub, (_object, { storage }) => {
    const record = createRoomStorage(storage).load();
    if (record === null) throw new Error("No room to rewrite");
    const withTried = {
      ...record,
      room: {
        ...record.room,
        autoQueue: { ...record.room.autoQueue, triedSeeds: [seed] },
      },
    };
    storage.sql.exec(
      "INSERT OR REPLACE INTO room (one, record) VALUES (1, ?)",
      JSON.stringify(withTried),
    );
    const loaded = createRoomStorage(storage).load();
    if (loaded === null) throw new Error("No room to rewrite");
    expect(loaded.room.autoQueue.triedSeeds).toEqual([seed]);
    const { triedSeeds: _, ...autoQueue } = loaded.room.autoQueue;
    const older = { ...loaded, room: { ...loaded.room, autoQueue } };
    storage.sql.exec(
      "INSERT OR REPLACE INTO room (one, record) VALUES (1, ?)",
      JSON.stringify(older),
    );
  });
  await evictDurableObject(stub);
  expect((await savedRoom(id)).record?.room.id).toBe(id);
});

test("a room keeps its tried songs when it is unloaded", async () => {
  const input = newRoom("tried-unloaded");
  const { id } = input.place;
  const stub = room(id);
  await stub.create(input);
  const seed = parseVideoId("triedseed01");
  if (seed === null) throw new Error("Bad fixture video");
  await runInDurableObject(stub, (_object, { storage }) => {
    const record = createRoomStorage(storage).load();
    if (record === null) throw new Error("No room to rewrite");
    const withTried = {
      ...record,
      room: {
        ...record.room,
        autoQueue: { ...record.room.autoQueue, triedSeeds: [seed] },
      },
    };
    storage.sql.exec(
      "INSERT OR REPLACE INTO room (one, record) VALUES (1, ?)",
      JSON.stringify(withTried),
    );
  });
  await evictDurableObject(stub);
  expect((await savedRoom(id)).record?.room.autoQueue.triedSeeds).toEqual([seed]);
});

test("a room saved before unloading is the same after", async () => {
  const input = newRoom("unloaded");
  const { id } = input.place;
  const stub = room(id);
  await stub.create(input);
  const before = await savedRoom(id);
  expect(before.record?.room.id).toBe(id);
  expect(before.log).toHaveLength(1);
  expect(before.alarm).toBeGreaterThan(Date.now());
  await evictDurableObject(stub);
  expect(await savedRoom(id)).toEqual(before);
});

test("an unknown room is not live and stores nothing", async () => {
  const { id } = newRoom("unknown").place;
  const stub = room(id);
  expect(await stub.settle({ id, turn: 1 })).toBe("gone");
  await runInDurableObject(stub, async (_object, { storage }) => {
    expect(tableNames(storage)).toEqual([]);
    expect(await storage.getAlarm()).toBeNull();
  });
});

test("a failure after rows and alarm were written undoes all of them", async () => {
  const input = newRoom("rollback");
  const { id } = input.place;
  const stub = room(id);
  await stub.create(input);
  const roomBefore = await savedRoom(id);
  await withRegistry((deps) => pair(deps, input.owner));
  const alarm = Date.now() + 60_000;
  await runInDurableObject(registry(), (_object, { storage }) => storage.setAlarm(alarm));
  const registryBefore = await savedRegistry();

  for (const wakeAt of [alarm + 60_000, null]) {
    const send = vi.fn(async () => {});
    const roomFault = vi.fn();
    await runInDurableObject(stub, async (_object, { storage }) => {
      const deps = roomDeps(failAfterAlarm(storage, roomFault), send);
      const rooms = deps.rooms;
      await expect(
        saveAndSendRoomEvent(
          {
            ...deps,
            rooms: {
              ...rooms,
              change: (id, apply) => rooms.change(id, (record) => ({ ...apply(record), wakeAt })),
            },
          },
          id,
          (work) => {
            work.draft.hasHadPlayer = true;
            work.log({ events: [{ type: "player-lost" }] });
            work.tellView(connectionId("observer"), input.owner.id);
            return { ok: true };
          },
        ),
      ).rejects.toThrow("After writing the alarm");
    });
    expect(roomFault).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
    await evictDurableObject(stub);
    expect(await savedRoom(id)).toEqual(roomBefore);

    const registryFault = vi.fn();
    await runInDurableObject(registry(), async (_object, { storage }) => {
      const store = createRegistryStorage(failAfterAlarm(storage, registryFault));
      await expect(
        store.change((record) => ({
          save: { ...record, starting: [[id, alarm]] },
          wakeAt,
          reply: undefined,
        })),
      ).rejects.toThrow("After writing the alarm");
    });
    expect(registryFault).toHaveBeenCalledOnce();
    await evictDurableObject(registry());
    expect(await savedRegistry()).toEqual(registryBefore);
  }
});

test("an alarm that cannot finish is set again", async () => {
  const input = newRoom("retry");
  const { id } = input.place;
  const stub = room(id);
  await stub.create(input);
  await runInDurableObject(stub, (_object, { storage }) =>
    createRoomStorage(storage).change(id, (record) => {
      if (record === null) throw new Error("No room to close");
      return {
        save: { record: { ...record, isClosing: true }, log: [] },
        wakeAt: Date.now() + 60_000,
        reply: undefined,
      };
    }),
  );
  const release = vi
    .spyOn(RegistryObject.prototype, "releasePlace")
    .mockRejectedValueOnce(new Error("Registry unavailable"));
  const before = Date.now();
  expect(await runDurableObjectAlarm(stub)).toBe(true);
  expect(release).toHaveBeenCalledOnce();
  const saved = await savedRoom(id);
  expect(saved.record?.isClosing).toBe(true);
  expect(saved.alarm).toBeGreaterThanOrEqual(before + CLEANUP_RETRY_MS);
  expect(saved.alarm).toBeLessThanOrEqual(Date.now() + CLEANUP_RETRY_MS);
  expect(await runDurableObjectAlarm(stub)).toBe(true);
  expect(await savedRoom(id)).toEqual({ record: null, log: [], alarm: null });
});

test("an alarm that fires early is set again for the same moment", async () => {
  const input = newRoom("early");
  const { id } = input.place;
  await room(id).create(input);
  const before = await savedRoom(id);
  expect(before.alarm).not.toBeNull();
  expect(await runDurableObjectAlarm(room(id))).toBe(true);
  expect(await savedRoom(id)).toEqual(before);
});

test("two owners asking for the last place get one room", async () => {
  await withRegistry(async (deps) => {
    for (let index = 1; index < MAX_OPEN_ROOMS; index++) {
      const owner = profile(`owner-${index}`);
      const pairing = await pair(deps, owner);
      expect(await startRoom(deps, owner, { pairing, wakes: null, sleeps: null })).toMatchObject({
        ok: true,
      });
    }
    const first = profile("first");
    const second = profile("second");
    const pairings = [await pair(deps, first), await pair(deps, second)] as const;
    const results = await Promise.all([
      startRoom(deps, first, { pairing: pairings[0], wakes: null, sleeps: null }),
      startRoom(deps, second, { pairing: pairings[1], wakes: null, sleeps: null }),
    ]);
    expect(results).toEqual(
      expect.arrayContaining([
        { ok: true, room: expect.any(String) },
        { ok: false, reason: "service-full" },
      ]),
    );
  });
  await evictDurableObject(registry());
  const { record } = await savedRegistry();
  expect(record.registry.openRooms.rooms).toHaveLength(MAX_OPEN_ROOMS);
  expect(record.starting).toEqual([]);
});

test("a room closes while the Registry is waiting for it", async () => {
  const owner = profile("closing");
  const id = await withRegistry(async (deps) => {
    const pairing = await pair(deps, owner);
    const result = await startRoom(deps, owner, { pairing, wakes: null, sleeps: null });
    if (!result.ok) throw new Error(result.reason);
    await closeRoom(deps, { id: result.room, turn: 1 });
    return result.room;
  });
  expect((await savedRegistry()).record.registry.openRooms.rooms).toEqual([]);
  expect(await savedRoom(id)).toEqual({ record: null, log: [], alarm: null });
  await runInDurableObject(room(id), (_object, { storage }) => {
    expect(tableNames(storage)).toEqual([]);
  });
});

test("the log keeps the newest 500 entries", async () => {
  const input = newRoom("log");
  const { id } = input.place;
  const stub = room(id);
  await stub.create(input);
  await runInDurableObject(stub, async (_object, { storage }) => {
    const rooms = createRoomStorage(storage);
    const extra = 5;
    const newest = LOG_ENTRIES_KEPT + extra;
    const at = Date.now();
    await rooms.change(id, (record) => {
      if (record === null) throw new Error("No room for the log");
      const log = Array.from({ length: newest - 1 }, (_, index) => ({
        cursor: index + 2,
        at,
        event: { type: "player-lost" } as const,
      }));
      return {
        save: { record: { ...record, logCount: newest }, log },
        wakeAt: at + 60_000,
        reply: undefined,
      };
    });
    const log = await rooms.readLog(id, null, LOG_ENTRIES_KEPT + 1);
    expect(log.map(({ cursor }) => cursor)).toEqual(
      Array.from({ length: LOG_ENTRIES_KEPT }, (_, index) => newest - index),
    );
    const previous = await rooms.readLog(id, newest, 2);
    expect(previous.map(({ cursor }) => cursor)).toEqual([newest - 1, newest - 2]);
  });
});

function tableNames(storage: DurableObjectStorage): string[] {
  return storage.sql
    .exec<{ name: string }>(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE '_cf_%'",
    )
    .toArray()
    .map(({ name }) => name);
}

function failAfterAlarm(storage: DurableObjectStorage, fail: () => void): DurableObjectStorage {
  return new Proxy(storage, {
    get(target, key: keyof DurableObjectStorage) {
      const value = target[key];
      if (key === "setAlarm" || key === "deleteAlarm") {
        return (...args: unknown[]) => {
          Reflect.apply(key === "setAlarm" ? target.setAlarm : target.deleteAlarm, target, args);
          fail();
          throw new Error("After writing the alarm");
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
