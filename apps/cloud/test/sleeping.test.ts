import {
  evictDurableObject,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { pairingId, type RoomId, roomId } from "@lmq/core/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "@lmq/core/domain/limits.ts";
import { startRoom } from "@lmq/core/usecases/start-room.ts";
import { wakeRoom } from "@lmq/core/usecases/wake-room.ts";
import { wakeSleepingRoom } from "@lmq/core/usecases/wake-sleeping-room.ts";
import { CLOSED } from "@lmq/protocol/connection.ts";
import { afterEach, expect, test, vi } from "vitest";
import { RegistryObject } from "../src/registry-object.ts";
import { RoomObject } from "../src/room-object.ts";
import { createRoomStorage } from "../src/room-storage.ts";
import {
  profile,
  registry,
  room,
  roomDeps,
  savedRegistry,
  savedRoom,
  withRegistry,
} from "./objects.ts";
import {
  api,
  closeSockets,
  connect,
  join,
  openPage,
  pairSpeaker,
  secret,
  speakers,
  start,
} from "./sockets.ts";

const owner = profile("test-owner");
const guest = profile("test-guest");
const DAY = 24 * 60 * 60 * 1000;
const PLAYER_ID = "66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925"; // of secret(0)
const old = roomId("room-old");

type Page = Awaited<ReturnType<typeof openPage>>;
type Player = Awaited<ReturnType<typeof connect>>;

afterEach(async () => {
  vi.restoreAllMocks();
  await closeSockets();
  await reset();
});

/** Both forms were live on 2027-01-02. By hand, so that they cannot change with the code. */
const liveRegistry = {
  registry: {
    pairings: {
      waiting: [],
      paired: [{ pairing: "my-pairing", ownerId: owner.id, playerId: PLAYER_ID, name: "IT" }],
    },
    openRooms: {
      rooms: [{ id: old, code: "ABCDEF", ownerId: owner.id, playerId: PLAYER_ID }],
    },
    wrongPairingCodes: { failures: [] },
    wrongRoomCodes: { failures: [] },
  },
  starting: [],
};

function song(n: number) {
  const about = { title: `Song ${n}`, channel: "C", durationSeconds: 200 };
  return { id: `entry-${n}`, song: { videoId: `v000000000${n}`, ...about }, addedBy: guest.id };
}

function liveRoomRecord(lastActivityAt: number, more: object = {}) {
  const member = { picture: null, isHere: false, lastSeenAt: lastActivityAt };
  return {
    room: {
      id: old,
      code: "ABCDEF",
      members: {
        ownerId: owner.id,
        members: [
          { ...member, id: owner.id, name: "Olga", role: "owner" },
          { ...member, id: guest.id, name: "Gia", role: "guest" },
        ],
      },
      playback: {
        queue: { entries: [song(2), song(3), song(4)] },
        history: { recent: ["v0000000001"], rejected: [], seeds: [], nextSeedIndex: 0 },
        current: {
          id: "play-1",
          entry: song(1),
          startDeadline: null,
          hasStarted: true,
          isPaused: true,
          positionSeconds: 70.5,
          measuredAt: lastActivityAt,
        },
        pausedBecause: "owner",
        failuresInARow: 0,
      },
      voting: { current: null, keptPlayId: null, keptTotals: null, openedAt: [] },
      volume: 40,
      autoQueue: { isEnabled: false, isResting: false, askedPick: null, triedSeeds: [] },
      lastActivityAt,
      playerLostAt: lastActivityAt,
    },
    pairing: "my-pairing",
    name: "IT",
    player: null,
    hasHadPlayer: true,
    commandNumber: 9,
    lookupCount: 4,
    positionReport: 3,
    logCount: 1,
    lookups: [],
    results: [],
    askedAt: [],
    commands: ["command-1"],
    isClosing: false,
    ...more,
  };
}

const oldEvent = { cursor: 1, at: 1, event: { type: "paused", by: owner.id } };

async function saveLive(record: object): Promise<void> {
  await runInDurableObject(registry(), (_object, { storage }) => {
    storage.sql.exec("CREATE TABLE registry (one INTEGER PRIMARY KEY, record TEXT)");
    storage.sql.exec("INSERT INTO registry VALUES (1, ?)", JSON.stringify(liveRegistry));
  });
  await runInDurableObject(room(old), async (_object, { storage }) => {
    storage.sql.exec("CREATE TABLE room (one INTEGER PRIMARY KEY CHECK (one = 1), record TEXT)");
    storage.sql.exec("CREATE TABLE log (cursor INTEGER PRIMARY KEY, at INTEGER, event TEXT)");
    storage.sql.exec("INSERT INTO room VALUES (1, ?)", JSON.stringify(record));
    storage.sql.exec("INSERT INTO log VALUES (1, 1, ?)", JSON.stringify(oldEvent.event));
    // Later, so that it runs when the test says so and never by itself.
    await storage.setAlarm(Date.now() + DAY);
  });
  await evictDurableObject(registry());
  await evictDurableObject(room(old));
}

/** As if nobody had used the room for this long. */
async function age(id: RoomId, ms: number): Promise<void> {
  await runInDurableObject(room(id), (_object, { storage }) => {
    const record = createRoomStorage(storage).load();
    if (record === null) throw new Error("No room to age");
    const aged = { ...record.room, lastActivityAt: record.room.lastActivityAt - ms };
    storage.sql.exec("UPDATE room SET record = ?", JSON.stringify({ ...record, room: aged }));
  });
}

async function fallAsleep(id: RoomId): Promise<void> {
  await age(id, 3 * DAY);
  expect(await runDurableObjectAlarm(room(id))).toBe(true);
  expect((await savedRoom(id)).record?.room.id).toBe(id);
}

async function enter(credential = secret(1)): Promise<{ player: Player; room: string }> {
  const player = await connect(credential);
  const message = await player.next();
  if (message?.type !== "in-room") throw new Error(`Not let in: ${message?.type}`);
  player.socket.send(JSON.stringify({ type: "hello", held: null }));
  expect(await until(player, "playback")).toBeDefined();
  return { player, room: message.room };
}

async function openRoom() {
  const { player: waiting, pairing } = await pairSpeaker(owner);
  const id = await start(owner);
  await waiting.close();
  const { player } = await enter();
  await join(guest, (await savedRoom(id)).record?.room.code ?? "");
  const page = await openPage(id, owner);
  await until(page, "activity");
  return { id, pairing, player, page };
}

async function until<Message extends { type: string }>(
  from: { next(): Promise<Message | null> },
  type: Message["type"],
): Promise<Message> {
  for (;;) {
    const message = await from.next();
    if (message?.type === type) return message;
  }
}

async function viewed(page: Page, type: "room" | "sleeping", turn: number) {
  for (;;) {
    const message = await until(page, type);
    if ("view" in message && message.view.turn === turn) return message.view;
  }
}

async function places() {
  const { rooms, sleeping } = (await savedRegistry()).record.registry.openRooms;
  const seen = ({ id, turn }: { id: string; turn: number }) => ({ id, turn });
  return { open: rooms.map(seen), sleeping: sleeping.map(seen) };
}

test("a registry and a room saved by the live version open, and the room sleeps after 3 days with everything", async () => {
  const lastActivityAt = Date.now() - 3 * DAY;
  await saveLive(liveRoomRecord(lastActivityAt));
  expect(await speakers(owner)).toMatchObject([{ name: "IT", room: { id: old, turn: 1 } }]);

  expect(await runDurableObjectAlarm(room(old))).toBe(true);

  const { record, log, alarm } = await savedRoom(old);
  const before = liveRoomRecord(lastActivityAt);
  expect(record).toMatchObject({ turn: 2, holdsPlace: false, isClosing: false, name: "IT" });
  const { code, members, volume, autoQueue, playback } = before.room;
  expect(record?.room).toMatchObject({ code, members, volume, autoQueue, lastActivityAt });
  expect(record?.room.playback).toMatchObject({
    queue: playback.queue,
    current: { entry: song(1), positionSeconds: 70.5 },
  });
  expect(log).toEqual([oldEvent]);
  expect(alarm).toBe(lastActivityAt + 30 * DAY);
  expect(await places()).toEqual({ open: [], sleeping: [{ id: old, turn: 2 }] });

  const waiting = await connect(secret(0));
  expect(await waiting.next()).toEqual({ type: "waiting" });
  const wakes = { id: old, turn: 2 };
  expect(await start(owner, "my-pairing", { wakes })).toBe(old);
  const player = await connect(secret(0));
  expect(await player.next()).toEqual({ type: "in-room", room: old });
  player.socket.send(JSON.stringify({ type: "hello", held: null }));
  expect(await until(player, "playback")).toMatchObject({
    isPaused: false,
    volume: 40,
    play: { videoId: "v0000000001", fromSeconds: 70.5 },
  });
});

test("a room that the live version left open is not touched before its 3 days", async () => {
  await saveLive(liveRoomRecord(Date.now() - 2 * DAY));
  await runDurableObjectAlarm(room(old));
  expect((await savedRoom(old)).record?.turn ?? 1).toBe(1);
  expect(await places()).toEqual({ open: [{ id: old, turn: 1 }], sleeping: [] });
});

test("an ending saved by the live version is carried out", async () => {
  await saveLive(liveRoomRecord(Date.now() - DAY, { isClosing: true }));
  await runDurableObjectAlarm(room(old));
  expect(await savedRoom(old)).toEqual({ record: null, log: [], alarm: null });
  expect(await places()).toEqual({ open: [], sleeping: [] });
});

test("a room sleeps and wakes again after both objects were unloaded", async () => {
  const { id } = await openRoom();
  await evictDurableObject(room(id));
  await evictDurableObject(registry());
  await fallAsleep(id);
  const waiting = await connect(secret(1));
  expect(await waiting.next()).toEqual({ type: "waiting" });
  await evictDurableObject(room(id));
  await evictDurableObject(registry());

  expect(await start(owner, undefined, { wakes: { id, turn: 2 } })).toBe(id);
  expect(await until(waiting, "reconnect")).toBeDefined();
  await evictDurableObject(room(id));
  await evictDurableObject(registry());
  expect((await enter()).room).toBe(id);
  const { record, log } = await savedRoom(id);
  expect(record).toMatchObject({ turn: 3, holdsPlace: false });
  // The speaker that arrives after a waking was on its way, so its arrival is no return.
  expect(log[0]?.event).toEqual({ type: "room-woke", by: owner.id });
});

test("its page opens while it sleeps, sees it wake and sees it sleep again", async () => {
  const { id, page } = await openRoom();
  await fallAsleep(id);
  const kept = { songs: 0, role: "owner", owner: owner.name, keptUntil: expect.any(Number) };
  expect(await viewed(page, "sleeping", 2)).toMatchObject(kept);

  const late = await openPage(id, guest);
  expect(await late.next()).toMatchObject({ type: "welcome" });
  expect(await late.next()).toMatchObject({
    type: "sleeping",
    view: { ...kept, role: "guest", speaker: null },
  });
  const waiting = await connect(secret(1));
  expect(await waiting.next()).toEqual({ type: "waiting" });
  await start(owner, undefined, { wakes: { id, turn: 2 } });
  for (const each of [page, late]) await viewed(each, "room", 3);
  await fallAsleep(id);
  for (const each of [page, late]) await viewed(each, "sleeping", 4);
});

test("the speaker waits while its room sleeps and enters the same room again", async () => {
  const { id, player } = await openRoom();
  await fallAsleep(id);
  expect(await until(player, "room-ended")).toEqual({ type: "room-ended" });
  expect(await player.closed).toBe(CLOSED.roomEnded);
  const waiting = await connect(secret(1));
  expect(await waiting.next()).toEqual({ type: "waiting" });
  await start(owner, undefined, { wakes: { id, turn: 2 } });
  expect(await waiting.next()).toEqual({ type: "reconnect" });
  expect((await enter()).room).toBe(id);
});

test("the old forms of starting, unpairing and ending are refused and end nothing", async () => {
  const { id, pairing, page } = await openRoom();
  const other = await pairSpeaker(owner, secret(2));
  await fallAsleep(id);
  await viewed(page, "sleeping", 2);
  for (const body of [
    { pairing, ends: null },
    { pairing: other.pairing, ends: id },
  ]) {
    expect((await api("/api/rooms", owner, body)).status).toBe(400);
  }
  expect((await api("/api/unpair-player", owner, { pairing, room: id })).status).toBe(400);
  page.socket.send(JSON.stringify({ type: "end-room", command: "end-1" }));
  expect(await until(page, "answer")).toMatchObject({ refused: "stale-confirmation" });
  expect(await places()).toEqual({ open: [], sleeping: [{ id, turn: 2 }] });
  expect((await savedRoom(id)).record).toMatchObject({ turn: 2, isClosing: false });

  page.socket.send(JSON.stringify({ type: "end-room", command: "end-2", turn: 2 }));
  expect(await page.closed).toBe(CLOSED.roomEnded);
  expect(await places()).toEqual({ open: [], sleeping: [] });
});

test("a room that cannot tell anyone when it falls asleep or wakes tells its open sockets later", async () => {
  const { id, pairing, player, page } = await openRoom();
  const silent = async () => {
    throw new Error("Nobody can be told");
  };
  const quietly = (run: (deps: ReturnType<typeof roomDeps>) => Promise<unknown>) =>
    runInDurableObject(room(id), (_object, { storage }) => {
      const deps = roomDeps(storage, silent);
      return run({ ...deps, registrySteps: { ...deps.registrySteps, sleepPlace: silent } });
    });
  await age(id, 3 * DAY);
  await quietly((deps) => wakeRoom(deps, id));
  expect((await savedRoom(id)).record).toMatchObject({ turn: 2, holdsPlace: true });
  expect(page.queued().filter((text) => text.includes("sleeping"))).toEqual([]);
  await runDurableObjectAlarm(room(id));
  await viewed(page, "sleeping", 2);
  expect(await until(player, "room-ended")).toBeDefined();
  expect((await savedRoom(id)).record).toMatchObject({ turn: 2, holdsPlace: false });

  const failed = await withRegistry((deps) =>
    startRoom(
      {
        ...deps,
        roomSteps: {
          ...deps.roomSteps,
          wake: (open, by) => quietly((each) => wakeSleepingRoom(each, open, by)).then(silent),
          settle: silent,
        },
      },
      owner,
      { pairing: pairingId(pairing), wakes: { id, turn: 2 }, sleeps: null },
    ),
  );
  expect(failed).toEqual({ ok: false, reason: "start-failed" });
  expect((await savedRoom(id)).record?.turn).toBe(3);
  expect(page.queued().filter((text) => text.includes('"type":"room"'))).toEqual([]);
  await runInDurableObject(registry(), (_object, { storage }) => {
    const { record } = storage.sql.exec<{ record: string }>("SELECT record FROM registry").one();
    const due = { ...JSON.parse(record), starting: [[id, Date.now()]] };
    storage.sql.exec("UPDATE registry SET record = ?", JSON.stringify(due));
  });
  await runDurableObjectAlarm(registry());
  await viewed(page, "room", 3);
  expect(await places()).toEqual({ open: [{ id, turn: 3 }], sleeping: [] });
});

test("a room has none of the steps that only know how to end it", () => {
  for (const name of ["close", "isLive", "letIn"]) expect(name in RoomObject.prototype).toBe(false);
  for (const name of ["start", "unpair"]) expect(name in RegistryObject.prototype).toBe(false);
});

test("the Registry cannot be reached while a room falls asleep: it sleeps, and frees its place later", async () => {
  const { id, page } = await openRoom();
  const sleepPlace = vi
    .spyOn(RegistryObject.prototype, "sleepPlace")
    .mockRejectedValue(new Error("Registry unavailable"));
  await fallAsleep(id);
  await viewed(page, "sleeping", 2);
  const { record, alarm } = await savedRoom(id);
  expect(record).toMatchObject({ turn: 2, holdsPlace: true });
  expect(Math.abs((alarm ?? 0) - Date.now() - CLEANUP_RETRY_MS)).toBeLessThan(5_000);
  expect(await places()).toEqual({ open: [{ id, turn: 1 }], sleeping: [] });

  sleepPlace.mockRestore();
  await runDurableObjectAlarm(room(id));
  expect((await savedRoom(id)).record).toMatchObject({ turn: 2, holdsPlace: false });
  expect(await places()).toEqual({ open: [], sleeping: [{ id, turn: 2 }] });
});
