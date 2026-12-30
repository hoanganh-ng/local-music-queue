import { expect, test } from "vitest";
import { type EntryId, entryId, type PersonId, playId } from "../../src/domain/ids.ts";
import { connectMember } from "../../src/usecases/connect-member.ts";
import { moveSong } from "../../src/usecases/move-song.ts";
import { removeSong } from "../../src/usecases/remove-song.ts";
import { runPlayerReport } from "../../src/usecases/run-room-event.ts";
import { ann, owner, type Party, PLAYER, party } from "./world.ts";

/** Olga's song plays, while one of Olga's and one of Ann's wait. */
async function queued(): Promise<Party> {
  const p = await party();
  await p.join(ann);
  await p.add(owner.id, "playing");
  await p.add(owner.id, "olga's");
  await p.add(ann.id, "ann's");
  return p;
}

function waitingId(p: Party, at: number): EntryId {
  return p.world.record(p.room).room.playback.queue.entries[at]?.id ?? entryId("none");
}

const playingId = (p: Party) => p.current?.entry.id ?? entryId("none");

async function end(p: Party): Promise<void> {
  const id = p.current?.id ?? playId("none");
  await runPlayerReport(p.world.deps, p.player(), (work) => work.log(work.room.reportEnded(id)));
}

async function viewOf(p: Party, profile: typeof ann) {
  const request = { room: p.room, profile, isDeliberate: false };
  const connected = await connectMember(p.world.deps, request);
  if (!connected.ok) throw new Error(connected.reason);
  return connected.view;
}

async function removable(p: Party, profile: typeof ann) {
  const { waiting } = await viewOf(p, profile);
  return waiting.map(({ song, canRemove }) => [song.title, canRemove]);
}

const logOf = (p: Party) => p.world.rooms.get(p.room)?.log ?? [];

test("guests remove only their own waiting songs", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.add(owner.id, "playing");
  await p.add(owner.id, "olga's");
  await p.add(ann.id, "ann's");
  const id = (at: number) =>
    w.record(p.room).room.playback.queue.entries[at]?.id ?? entryId("none");
  const started = p.current?.entry.id ?? entryId("none");
  expect(await removeSong(w.deps, p.from(ann.id), id(0))).toEqual({
    ok: false,
    reason: "forbidden",
  });
  expect(await removeSong(w.deps, p.from(ann.id), id(1))).toEqual({ ok: true });
  expect(await removeSong(w.deps, p.from(owner.id), started)).toEqual({
    ok: false,
    reason: "not-waiting",
  });
  expect(p.waiting).toEqual(["olga's"]);
});

test("the owner removes anyone's waiting song and the log says so", async () => {
  const p = await queued();
  const annsId = waitingId(p, 1);
  expect(await removeSong(p.world.deps, p.from(owner.id), annsId)).toEqual({ ok: true });
  expect(p.waiting).toEqual(["olga's"]);
  expect(logOf(p).at(-1)?.event).toMatchObject({
    type: "song-removed",
    entry: { id: annsId },
    by: owner.id,
  });
});

test("a song already removed is no longer waiting", async () => {
  const p = await queued();
  const annsId = waitingId(p, 1);
  await removeSong(p.world.deps, p.from(owner.id), annsId);
  expect(await removeSong(p.world.deps, p.from(ann.id), annsId)).toEqual({
    ok: false,
    reason: "not-waiting",
  });
});

test("removing and moving leave the playing song alone and command nothing", async () => {
  const p = await queued();
  const w = p.world;
  const current = p.current;
  const commands = w.playback(PLAYER);
  await moveSong(w.deps, p.from(owner.id), waitingId(p, 1), 0);
  await removeSong(w.deps, p.from(owner.id), waitingId(p, 0));
  expect(await moveSong(w.deps, p.from(owner.id), playingId(p), 0)).toEqual({
    ok: false,
    reason: "not-waiting",
  });
  expect(p.current).toEqual(current);
  expect(w.playback(PLAYER)).toEqual(commands);
});

test("the owner's new order is what plays", async () => {
  const p = await queued();
  const annsId = waitingId(p, 1);
  expect(await moveSong(p.world.deps, p.from(owner.id), annsId, 0)).toEqual({ ok: true });
  expect(p.waiting).toEqual(["ann's", "olga's"]);
  expect(logOf(p).at(-1)?.event).toMatchObject({
    type: "song-moved",
    entry: { id: annsId },
    by: owner.id,
  });
  await end(p);
  expect(p.current?.entry.id).toBe(annsId);
  expect(p.waiting).toEqual(["olga's"]);
});

test("a guest's view offers removal of their own waiting song only", async () => {
  const p = await queued();
  expect(await removable(p, ann)).toEqual([
    ["olga's", false],
    ["ann's", true],
  ]);
});

test("a guest's view offers no removal of their song once it plays", async () => {
  const p = await queued();
  await end(p);
  await end(p);
  expect(await viewOf(p, ann)).toMatchObject({
    current: { song: { title: "ann's" }, isMine: true, canRemove: false },
    waiting: [],
  });
});

test("a guest cannot move a song, not even their own or one that is not waiting", async () => {
  const p = await queued();
  const forbidden = { ok: false, reason: "forbidden" };
  const move = (person: PersonId, id: EntryId) => moveSong(p.world.deps, p.from(person), id, 0);
  expect(await move(ann.id, waitingId(p, 1))).toEqual(forbidden);
  expect(await move(ann.id, playingId(p))).toEqual(forbidden);
  expect(await move(ann.id, entryId("none"))).toEqual(forbidden);
  expect(p.waiting).toEqual(["olga's", "ann's"]);
});

test("a move that leaves the order as it was succeeds without a log entry", async () => {
  const p = await queued();
  const w = p.world;
  const before = logOf(p);
  w.sent.length = 0;
  expect(await moveSong(w.deps, p.from(owner.id), waitingId(p, 0), 0)).toEqual({ ok: true });
  expect(await moveSong(w.deps, p.from(owner.id), waitingId(p, 1), 9)).toEqual({ ok: true });
  expect(p.waiting).toEqual(["olga's", "ann's"]);
  expect(logOf(p)).toEqual(before);
  expect(w.sent.map(({ message }) => message.type)).not.toContain("log");
});
