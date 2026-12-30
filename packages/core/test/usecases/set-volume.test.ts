import { expect, test } from "vitest";
import {
  commandId,
  connectionId,
  entryId,
  pairingId,
  playId,
  roomId,
} from "../../src/domain/ids.ts";
import { CLEANUP_RETRY_MS, COMMANDS_REMEMBERED } from "../../src/domain/limits.ts";
import type { PersonLookup } from "../../src/ports/room-store.ts";
import { runPlayerReport, runRoomEvent } from "../../src/usecases/run-room-event.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { wakeRoom } from "../../src/usecases/wake-room.ts";
import { aSong, HOUR, SECOND } from "../domain/builders.ts";
import { ann, ben, owner, type Party, PLAYER, party } from "./world.ts";

const SCREEN = connectionId("screen-1");
const ownerTab = connectionId("tab-sub-owner");
const annTab = connectionId("tab-sub-ann");

function openScreen(p: Party): void {
  p.world.open.push({ id: SCREEN, person: "screen", room: p.room });
}

test("saves once, then tells everyone who can be reached", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  w.dead.add(connectionId("tab-sub-ann"));
  const { roomWrites, logReads } = w.count;
  expect(await setVolume(w.deps, p.from(owner.id), 40)).toEqual({ ok: true });
  expect(w.count).toMatchObject({ roomWrites: roomWrites + 1, logReads });
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: null, volume: 40 });
  expect(w.to(connectionId("tab-sub-owner")).at(-1)).toMatchObject({
    type: "room",
    view: { volume: 40 },
  });
});
test("every member's page receives its own changed view", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  w.sent.length = 0;
  await setVolume(w.deps, p.from(owner.id), 40);
  expect(w.to(ownerTab)).toMatchObject([{ type: "room", view: { role: "owner", volume: 40 } }]);
  expect(w.to(annTab)).toMatchObject([{ type: "room", view: { role: "guest", volume: 40 } }]);
});
test("sends nothing when saving fails", async () => {
  const p = await party();
  const w = p.world;
  w.sent.length = 0;
  w.failNext = "room.change";
  await expect(setVolume(w.deps, p.from(owner.id), 10)).rejects.toThrow();
  expect(w.sent).toEqual([]);
  expect(w.record(p.room).room.volume).toBe(100);
});
test("a refused action is still activity, a repeated one is not", async () => {
  const p = await party();
  const w = p.world;
  const active = () => w.record(p.room).room.lastActivityAt;
  w.now += SECOND;
  expect(await setVolume(w.deps, p.from(owner.id), 101)).toEqual({
    ok: false,
    reason: "out-of-range",
  });
  expect(active()).toBe(w.now);
  const change = p.from(owner.id);
  await setVolume(w.deps, change, 30);
  await setVolume(w.deps, p.from(owner.id), 50);
  const before = active();
  w.now += SECOND;
  expect(await setVolume(w.deps, change, 30)).toEqual({ ok: true });
  expect(w.record(p.room).room.volume).toBe(50);
  expect(active()).toBe(before);
});
test("an action at the twelfth idle hour finds the room ended", async () => {
  const p = await party();
  p.world.now = p.world.record(p.room).room.lastActivityAt + 12 * HOUR;
  expect(await setVolume(p.world.deps, p.from(owner.id), 10)).toEqual({
    ok: false,
    reason: "room-ended",
  });
});
test("an extra wake-up saves nothing and leaves the next one set", async () => {
  const p = await party();
  const w = p.world;
  const { roomWrites } = w.count;
  const wakeAt = w.rooms.get(p.room)?.wakeAt;
  await wakeRoom(w.deps, p.room);
  expect(w.count.roomWrites).toBe(roomWrites);
  expect(w.rooms.get(p.room)?.wakeAt).toBe(wakeAt);
});

test("a stranger's action is refused and is not activity", async () => {
  const p = await party();
  const w = p.world;
  const stranger = p.from(ben.id);
  w.open.push({ id: stranger.connection, person: ben.id, room: p.room });
  const before = w.record(p.room);
  w.sent.length = 0;
  w.now += SECOND;
  expect(await setVolume(w.deps, stranger, 10)).toEqual({ ok: false, reason: "not-a-member" });
  expect(w.record(p.room)).toEqual(before);
  expect(w.sent).toEqual([]);
});
test("a big screen acting in the owner's name is refused and is not activity", async () => {
  const p = await party();
  const w = p.world;
  openScreen(p);
  const before = w.record(p.room);
  w.now += SECOND;
  const request = p.from(owner.id, SCREEN);
  expect(await setVolume(w.deps, request, 10)).toEqual({ ok: false, reason: "not-a-member" });
  expect(w.record(p.room)).toEqual(before);
});
test("a member cannot act through someone else's page or a page in another room", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const elsewhere = connectionId("tab-elsewhere");
  w.open.push({ id: elsewhere, person: owner.id, room: roomId("room-2") });
  for (const connection of [annTab, elsewhere]) {
    expect(await setVolume(w.deps, p.from(owner.id, connection), 10)).toEqual({
      ok: false,
      reason: "not-a-member",
    });
  }
});
test("a guest may not change the volume, but trying is activity", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  w.now += SECOND;
  expect(await setVolume(w.deps, p.from(ann.id), 10)).toEqual({ ok: false, reason: "forbidden" });
  expect(w.record(p.room).room).toMatchObject({ volume: 100, lastActivityAt: w.now });
});
test("at 3 idle hours the auto queue rests before the action wakes it", async () => {
  const p = await party();
  const w = p.world;
  w.now = w.record(p.room).room.lastActivityAt + 3 * HOUR;
  await setVolume(w.deps, p.from(owner.id), 10);
  const log = w.rooms.get(p.room)?.log ?? [];
  expect(log.slice(-2).map((entry) => entry.event.type)).toEqual([
    "auto-queue-rested",
    "auto-queue-woke",
  ]);
  expect(log.map((entry) => entry.cursor)).toEqual(log.map((_, index) => index + 1));
  expect(w.to(ownerTab).at(-1)).toMatchObject({
    type: "log",
    lines: [{ event: { type: "auto-queue-rested" } }, { event: { type: "auto-queue-woke" } }],
  });
});
test("the 201st accepted command forgets the first", async () => {
  const p = await party();
  const w = p.world;
  const first = p.from(owner.id);
  await setVolume(w.deps, first, 1);
  for (let sent = 1; sent < COMMANDS_REMEMBERED; sent++) {
    await setVolume(w.deps, p.from(owner.id), 2);
  }
  await setVolume(w.deps, first, 1);
  expect(w.record(p.room).room.volume).toBe(2);
  await setVolume(w.deps, p.from(owner.id), 3);
  expect(w.record(p.room).commands).toHaveLength(COMMANDS_REMEMBERED);
  await setVolume(w.deps, first, 1);
  expect(w.record(p.room).room.volume).toBe(1);
});
test("a refused command is not remembered", async () => {
  const p = await party();
  const request = p.from(owner.id);
  await setVolume(p.world.deps, request, 101);
  expect(await setVolume(p.world.deps, request, 20)).toEqual({ ok: true });
  expect(p.world.record(p.room).room.volume).toBe(20);
});
test("a repeated command only shows the person the current view", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const request = p.from(owner.id);
  await setVolume(w.deps, request, 30);
  const { roomWrites } = w.count;
  w.sent.length = 0;
  await setVolume(w.deps, request, 30);
  expect(w.count.roomWrites).toBe(roomWrites);
  expect(w.sent).toEqual([
    { to: ownerTab, message: { type: "room", view: expect.objectContaining({ volume: 30 }) } },
  ]);
});
test("an expired room is saved as closing and only says that it ended", async () => {
  const p = await party();
  const w = p.world;
  openScreen(p);
  w.sent.length = 0;
  w.now += 12 * HOUR;
  w.failNext = "registry.change"; // so that the closing room is still there to look at
  await wakeRoom(w.deps, p.room);
  expect(w.record(p.room).isClosing).toBe(true);
  expect(w.rooms.get(p.room)?.wakeAt).toBe(w.now + CLEANUP_RETRY_MS);
  const ended = { type: "room-ended" };
  expect(w.sent).toHaveLength(3);
  expect(w.sent).toEqual(
    expect.arrayContaining([ownerTab, SCREEN, PLAYER].map((to) => ({ to, message: ended }))),
  );
});
test("a closing room refuses, saves nothing and says again that it ended", async () => {
  const p = await party();
  const w = p.world;
  w.failNext = "registry.change";
  await runRoomEvent(w.deps, p.room, ({ draft }) => {
    draft.isClosing = true;
    return { ok: true };
  });
  const { roomWrites } = w.count;
  w.sent.length = 0;
  w.now += 3 * HOUR; // the auto queue would rest now if the room were still live
  w.failNext = "registry.change";
  expect(await setVolume(w.deps, p.from(owner.id), 10)).toEqual({
    ok: false,
    reason: "room-ended",
  });
  expect(w.count.roomWrites).toBe(roomWrites);
  expect(w.rooms.get(p.room)?.wakeAt).toBe(w.now + CLEANUP_RETRY_MS);
  expect(w.sent).toEqual([ownerTab, PLAYER].map((to) => ({ to, message: { type: "room-ended" } })));
});
test("new log lines go to members' pages only, with names instead of IDs", async () => {
  const p = await party();
  const w = p.world;
  openScreen(p);
  w.open.push({ id: connectionId("tab-stranger"), person: ben.id, room: p.room });
  w.sent.length = 0;
  await runRoomEvent(w.deps, p.room, (work) => {
    work.log(work.room.arrive(ann, work.now));
    return { ok: true };
  });
  const line = { cursor: 2, at: w.now, event: { type: "joined", person: "Ann" } };
  expect(w.sent).toEqual([{ to: ownerTab, message: { type: "log", lines: [line] } }]);
});
test("waking a room that is gone does not bring it back", async () => {
  const p = await party();
  p.world.rooms.clear();
  await wakeRoom(p.world.deps, p.room);
  expect(p.world.rooms.size).toBe(0);
});
test("only a changed play, pause or volume commands the player, with a rising number", async () => {
  const p = await party();
  const w = p.world;
  const song = aSong("a");
  await runRoomEvent(w.deps, p.room, ({ room, now }) => {
    room.addSong({ entryId: entryId("a"), song, by: owner.id });
    room.startNext(playId("a"), now);
    return { ok: true };
  });
  const started = w.playback(PLAYER);
  const number = started.at(-1)?.number ?? 0;
  const play = { id: playId("a"), videoId: song.videoId, fromSeconds: 0 };
  expect(started.at(-1)).toMatchObject({ play, isPaused: false });

  await runPlayerReport(w.deps, p.player(), ({ room, now }) => {
    room.reportStarted(playId("a"), now);
    room.reportPosition(playId("a"), 5, now);
  });
  await setVolume(w.deps, p.from(owner.id), 100);
  expect(w.playback(PLAYER)).toHaveLength(started.length);

  w.now += SECOND;
  await runRoomEvent(w.deps, p.room, ({ room, now }) => room.pause(owner.id, now));
  expect(w.playback(PLAYER).at(-1)).toEqual({
    type: "playback",
    number: number + 1,
    play: { ...play, fromSeconds: 6 },
    isPaused: true,
    volume: 100,
  });
});
test("an offline speaker is sent nothing", async () => {
  const p = await party();
  const w = p.world;
  await runRoomEvent(w.deps, p.room, (work) => {
    work.draft.player = null;
    work.log(work.room.playerLost(work.now));
    return { ok: true };
  });
  const { commandNumber } = w.record(p.room);
  w.sent.length = 0;
  await setVolume(w.deps, p.from(owner.id), 10);
  expect(w.to(PLAYER)).toEqual([]);
  expect(w.record(p.room)).toMatchObject({ commandNumber, room: { volume: 10 } });
});
test("only the room's own pairing and current connection may report", async () => {
  const p = await party();
  const { deps } = p.world;
  let reports = 0;
  const report = () => {
    reports++;
  };
  const refused = { ok: false, reason: "not-the-player" };
  const otherPairing = { ...p.player(), pairing: pairingId("other") };
  expect(await runPlayerReport(deps, otherPairing, report)).toEqual(refused);
  expect(await runPlayerReport(deps, p.player(connectionId("old")), report)).toEqual(refused);
  expect(reports).toBe(0);
  expect(await runPlayerReport(deps, p.player(), report)).toEqual({ ok: true });
  expect(reports).toBe(1);
});
test("wakes for a lookup that is due, tells its asker and drops old results", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const due = w.now + 15 * SECOND;
  const lookup: PersonLookup = {
    kind: "person",
    videoId: null,
    id: commandId("search"),
    person: ann.id,
    connection: annTab,
    order: 1,
    due,
  };
  await runRoomEvent(w.deps, p.room, ({ draft }) => {
    draft.lookups = [lookup, { ...lookup, id: commandId("later"), due: due + 1 }];
    draft.results = [
      { person: ann.id, lookup: commandId("old"), order: 0, keptUntil: due, videos: [] },
    ];
    return { ok: true };
  });
  expect(w.rooms.get(p.room)?.wakeAt).toBe(due);

  w.now = due;
  w.sent.length = 0;
  await wakeRoom(w.deps, p.room);
  expect(w.sent).toEqual([
    { to: annTab, message: { type: "lookup-failed", lookup: "search", reason: "timed-out" } },
  ]);
  expect(w.record(p.room)).toMatchObject({ lookups: [{ id: "later" }], results: [] });
  expect(w.rooms.get(p.room)?.wakeAt).toBe(due + 1);
});
test("answers from the final record", async () => {
  const p = await party();
  const outcome = await runRoomEvent(
    p.world.deps,
    p.room,
    ({ room }) => room.setVolume(70),
    (record) => ({ volume: record.room.volume }),
  );
  expect(outcome).toEqual({ ok: true, volume: 70 });
});
