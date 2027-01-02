import { expect, test } from "vitest";
import type { Code } from "../../src/domain/code.ts";
import {
  attemptKey,
  commandId,
  connectionId,
  entryId,
  type PersonId,
  playerId,
  playId,
} from "../../src/domain/ids.ts";
import {
  LOG_ENTRIES_KEPT,
  LOG_PAGE_SIZE,
  MAX_WRONG_ROOM_CODES,
  VOTE_COOLDOWN_MS,
  VOTE_LENGTH_MS,
} from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import type { Outcome } from "../../src/domain/outcome.ts";
import type { Events, RoomEvent } from "../../src/domain/room-event.ts";
import type { ResultSet } from "../../src/ports/room-store.ts";
import { changeRegistry } from "../../src/usecases/change-registry.ts";
import { connectMember } from "../../src/usecases/connect-member.ts";
import { disconnectMember } from "../../src/usecases/disconnect-member.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { joinRoom } from "../../src/usecases/join-room.ts";
import { offerPairingCode } from "../../src/usecases/offer-pairing-code.ts";
import { pairPlayer } from "../../src/usecases/pair-player.ts";
import { pauseRoom } from "../../src/usecases/pause-room.ts";
import { readActivity } from "../../src/usecases/read-activity.ts";
import { resumeRoom } from "../../src/usecases/resume-room.ts";
import type { RoomView } from "../../src/usecases/room-view.ts";
import type { RoomWork } from "../../src/usecases/room-work.ts";
import { runRoomEvent } from "../../src/usecases/run-room-event.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { watchRoom } from "../../src/usecases/watch-room.ts";
import { aSong, HOUR, MINUTE, SECOND } from "../domain/builders.ts";
import {
  ann,
  atEveryStop,
  ben,
  cur,
  openView,
  owner,
  Party,
  party,
  typed,
  video,
  type World,
} from "./world.ts";

const annTab = connectionId("tab-sub-ann");
const noSuchRoom = { ok: false, reason: "no-such-room" };
const tooMany = { ok: false, reason: "too-many-attempts" };
const annKey = attemptKey("key-Ann");

function codeOf(p: Party): Code {
  return p.world.record(p.room).room.code;
}

function wrongCodeFor(p: Party): Code {
  return typed(codeOf(p) === "222222" ? "333333" : "222222");
}

function tryCode(w: World, code: Code, profile: Profile = ann) {
  return joinRoom(w.deps, { code, attemptKey: attemptKey(`key-${profile.name}`), profile });
}

/** How many wrong codes are counted against Ann. */
function counted(w: World): number {
  const { failures } = w.registry.registry.wrongRoomCodes;
  return failures.find(([key]) => key === annKey)?.[1].length ?? 0;
}

function memberOf(p: Party, person: PersonId) {
  return p.world.record(p.room).room.members.members.find((member) => member.id === person);
}

/** Changes the room in ways whose own actions come in later tasks. */
async function arrange(p: Party, change: (work: RoomWork) => void): Promise<void> {
  const done = await runRoomEvent(p.world.deps, p.room, (work) => {
    change(work);
    return { ok: true };
  });
  expect(done).toEqual({ ok: true });
}

function log(p: Party, ...events: RoomEvent[]): Promise<void> {
  return arrange(p, (work) => work.log({ events }));
}

/** Ann's song plays, and one by Ann, one by Ben and two by the owner wait. */
function fillQueue(p: Party): Promise<void> {
  return arrange(p, ({ room, now }) => {
    const add = (name: string, by: PersonId) =>
      room.addSong({ entryId: entryId(name), song: aSong(name), by });
    add("a1", ann.id);
    room.startNext(playId("play-1"), now);
    add("a2", ann.id);
    add("b1", ben.id);
    add("o1", owner.id);
    add("o2", owner.id);
  });
}

async function closeTab(p: Party, person: PersonId, tab: string): Promise<void> {
  const { open, deps } = p.world;
  open.splice(
    open.findIndex((page) => page.id === tab),
    1,
  );
  await disconnectMember(deps, { room: p.room, person, connection: connectionId(tab) });
}

async function viewOf(p: Party, profile: Profile): Promise<RoomView> {
  const request = { room: p.room, profile, isDeliberate: false };
  const connected = await connectMember(p.world.copy().deps, request);
  return openView(connected);
}

async function screenOf(p: Party) {
  const watched = await watchRoom(p.world.deps, p.room);
  if (!watched.ok) throw new Error(watched.reason);
  return watched.view;
}

test("a person is here while any of their pages is open, also after an automatic reconnect", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.openTab(ann, connectionId("ann-2"));
  const drop = async (id: string) => {
    w.open.splice(
      w.open.findIndex((open) => open.id === id),
      1,
    );
    await disconnectMember(w.deps, { room: p.room, person: ann.id, connection: connectionId(id) });
  };
  const isHere = () => w.record(p.room).room.members.members.find((m) => m.id === ann.id)?.isHere;
  await drop("ann-2");
  expect(isHere()).toBe(true);
  await drop("tab-sub-ann");
  expect(isHere()).toBe(false);
  const { lastActivityAt } = w.record(p.room).room;
  w.now += MINUTE;
  await p.openTab(ann);
  expect(isHere()).toBe(true);
  expect(w.record(p.room).room.lastActivityAt).toBe(lastActivityAt);
  expect(w.rooms.get(p.room)?.log.filter((entry) => entry.event.type === "joined")).toHaveLength(2);
});
test("a closing page that is still listed as open does not keep the person here", async () => {
  const p = await party();
  await p.join(ann);
  await disconnectMember(p.world.deps, { room: p.room, person: ann.id, connection: annTab });
  expect(memberOf(p, ann.id)?.isHere).toBe(false);
});
test("no account ID reaches a page", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  w.open.push({ id: connectionId("tv"), person: "screen", room: p.room });
  await p.join(ben);
  const page = await readActivity(w.deps, { room: p.room, person: ann.id, before: null });
  expect(page).toMatchObject({
    ok: true,
    lines: [{ event: { type: "joined", person: "Ben" } }, {}, {}],
  });
  expect(
    JSON.stringify([w.sent.map((sent) => sent.message), page, await watchRoom(w.deps, p.room)]),
  ).not.toContain("sub-");
});

test("joining answers the room and is activity", async () => {
  const p = await party();
  const w = p.world;
  w.now += SECOND;
  expect(await tryCode(w, codeOf(p))).toEqual({ ok: true, room: p.room });
  expect(w.record(p.room).room.lastActivityAt).toBe(w.now);
  expect(counted(w)).toBe(0);
  expect(await p.openTab(ann)).toMatchObject({
    shown: { type: "room", view: { code: codeOf(p), role: "guest", isSpeakerOnline: true } },
  });
});
test("a let-in stopped anywhere leaves one member or none, and joining again works", async () => {
  const setUp = async () => {
    const p = await party();
    return { world: p.world, p };
  };
  const joinedBeforeRetry = new Set<boolean>();
  const stops = await atEveryStop(
    setUp,
    ({ world, p }) => world.deps.roomSteps.admit(p.room, ann),
    async ({ world, p }) => {
      const members = () =>
        world.record(p.room).room.members.members.filter(({ id }) => id === ann.id);
      expect(members().length).toBeLessThanOrEqual(1);
      joinedBeforeRetry.add(members().length === 1);
      expect(await tryCode(world, codeOf(p))).toEqual({ ok: true, room: p.room });
      expect(members()).toMatchObject([{ role: "guest", isHere: false }]);
      const joins = world.rooms.get(p.room)?.log.filter(({ event }) => event.type === "joined");
      expect(joins).toHaveLength(2);
    },
  );
  expect(stops).toBeGreaterThanOrEqual(3);
  expect(joinedBeforeRetry).toEqual(new Set([false, true]));
});
test("a person who joins without opening a page is a member but not here", async () => {
  const p = await party();
  await tryCode(p.world, codeOf(p));
  expect(memberOf(p, ann.id)).toMatchObject({ role: "guest", isHere: false });
});
test("a page that closed before it connected does not leave the person here", async () => {
  const p = await party();
  await tryCode(p.world, codeOf(p));
  await disconnectMember(p.world.deps, { room: p.room, person: ann.id, connection: annTab });
  const request = { room: p.room, profile: ann, isDeliberate: false };
  expect(await connectMember(p.world.deps, request)).toMatchObject({ ok: true });
  expect(memberOf(p, ann.id)?.isHere).toBe(false);
});
test("joining again with a page open leaves the person here and is logged once", async () => {
  const p = await party();
  await p.join(ann);
  await tryCode(p.world, codeOf(p));
  expect(memberOf(p, ann.id)?.isHere).toBe(true);
  expect(p.world.rooms.get(p.room)?.log).toHaveLength(2);
});
test("wrong, starting and expired codes read the same and count once each", async () => {
  const p = await party();
  const w = p.world;
  const code = codeOf(p);
  expect(await tryCode(w, wrongCodeFor(p))).toEqual(noSuchRoom);
  expect(counted(w)).toBe(1);

  await changeRegistry(w.deps, ({ starting, now }) => starting.set(p.room, now + MINUTE));
  expect(await tryCode(w, code)).toEqual(noSuchRoom);
  expect(counted(w)).toBe(2);
  expect(memberOf(p, ann.id)).toBeUndefined();
  await changeRegistry(w.deps, ({ starting }) => starting.delete(p.room));

  await changeRegistry(w.deps, ({ registry }) => {
    // Two attempts so near the end that they are still counted when the room expires.
    registry.recordWrongCode("room", annKey, w.now + 720 * HOUR - SECOND);
    registry.recordWrongCode("room", annKey, w.now + 720 * HOUR - SECOND);
  });
  const before = counted(w);
  w.now += 720 * HOUR; // no wake-up ran, so the Registry still lists the room
  expect(await tryCode(w, code)).toEqual(noSuchRoom);
  expect(before).toBe(2);
  expect(counted(w)).toBe(3);
});
test("the eleventh try is too many, even with the right code, until the window has passed", async () => {
  const p = await party();
  const w = p.world;
  for (let tries = 0; tries < MAX_WRONG_ROOM_CODES; tries++) {
    expect(await tryCode(w, wrongCodeFor(p))).toEqual(noSuchRoom);
  }
  expect(await tryCode(w, codeOf(p))).toEqual(tooMany);
  expect(await tryCode(w, wrongCodeFor(p))).toEqual(tooMany);
  expect(counted(w)).toBe(MAX_WRONG_ROOM_CODES);
  expect(memberOf(p, ann.id)).toBeUndefined();
  expect(await tryCode(w, codeOf(p), ben)).toMatchObject({ ok: true });
  w.now += 10 * MINUTE;
  expect(await tryCode(w, codeOf(p))).toMatchObject({ ok: true });
});
test("a storage failure while joining rejects, counts no attempt and admits nobody", async () => {
  const p = await party();
  const w = p.world;
  w.failNext = "room.change";
  await expect(tryCode(w, codeOf(p))).rejects.toThrow("room.change");
  w.failNext = "registry.change";
  await expect(tryCode(w, wrongCodeFor(p))).rejects.toThrow("registry.change");
  expect(counted(w)).toBe(0);
  expect(memberOf(p, ann.id)).toBeUndefined();
});
test("joining at the moment a room expires does not revive it", async () => {
  const p = await party();
  const w = p.world;
  const code = codeOf(p);
  w.now += 720 * HOUR;
  const tries = await Promise.all([tryCode(w, code), tryCode(w, code, ben)]);
  expect(tries).toEqual([noSuchRoom, noSuchRoom]);
  expect(w.rooms.size).toBe(0);
  expect(w.registry.registry.openRooms.rooms).toEqual([]);
});
test("neither kind of reconnect revives an expired room", async () => {
  for (const isDeliberate of [false, true]) {
    const p = await party();
    const w = p.world;
    await p.join(ann);
    w.now += 720 * HOUR;
    expect(await connectMember(w.deps, { room: p.room, profile: ann, isDeliberate })).toEqual({
      ok: false,
      reason: "room-ended",
    });
    expect(w.rooms.size).toBe(0);
  }
});
test("only a deliberate return is activity", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const joinedAt = w.now;
  w.now += MINUTE;
  await connectMember(w.deps, { room: p.room, profile: ann, isDeliberate: false });
  expect(w.record(p.room).room.lastActivityAt).toBe(joinedAt);
  await connectMember(w.deps, { room: p.room, profile: ann, isDeliberate: true });
  expect(w.record(p.room).room.lastActivityAt).toBe(w.now);
});
test("a stranger cannot connect, read the log or prolong the room", async () => {
  const p = await party();
  const w = p.world;
  const before = w.record(p.room);
  const { logReads } = w.count;
  w.now += MINUTE;
  const refused = { ok: false, reason: "not-a-member" };
  const connect = { room: p.room, profile: ann, isDeliberate: true };
  expect(await connectMember(w.deps, connect)).toEqual(refused);
  expect(await readActivity(w.deps, { room: p.room, person: ann.id, before: null })).toEqual(
    refused,
  );
  await disconnectMember(w.deps, { room: p.room, person: ann.id, connection: annTab });
  expect(w.record(p.room)).toEqual(before);
  expect(w.count.logReads).toBe(logReads);
});
test("a guest who reconnected by themselves still counts for votes over an hour later", async () => {
  const p = await party();
  await p.join(ann);
  await p.join(ben);
  await fillQueue(p);
  await arrange(p, ({ room, now }) => room.reportStarted(playId("play-1"), now));
  await closeTab(p, ann.id, "tab-sub-ann");
  const gone = p.world.copy();
  await p.openTab(ann);
  await p.world.advance(HOUR + MINUTE);
  gone.now = p.world.now;
  expect((await viewOf(p, ben)).voteBlocked).toBeNull();
  expect((await viewOf(new Party(gone, p.room), ben)).voteBlocked).toBe("too-few-guests");
});

test("connecting returns the person's own kept results and nobody else's", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.join(ben);
  const keptUntil = w.now + 10 * MINUTE;
  const set = (person: PersonId, name: string, order: number): ResultSet => ({
    person,
    lookup: commandId(name),
    order,
    keptUntil,
    videos: [video(name)],
  });
  await arrange(p, ({ draft }) => {
    draft.results = [set(ben.id, "for-ben", 1), set(ann.id, "for-ann", 2)];
  });
  const connect = (profile: Profile) =>
    connectMember(w.deps, { room: p.room, profile, isDeliberate: false });
  const anns = await connect(ann);
  expect(anns).toMatchObject({ ok: true });
  expect(anns.ok && anns.results).toEqual({ lookup: "for-ann", videos: [video("for-ann")] });
  expect(await connect(owner)).toMatchObject({ ok: true, results: null });
  const shown = [w.sent, openView(anns), await screenOf(p)];
  expect(JSON.stringify(shown)).not.toContain("for-");
  w.now = keptUntil;
  expect(await connect(ann)).toMatchObject({ ok: true, results: null });
});

test("a view counts the reader's own waiting songs", async () => {
  const p = await party();
  await p.join(ann);
  await p.join(ben);
  await fillQueue(p);
  expect((await viewOf(p, ann)).ownWaiting).toEqual({ count: 1, limit: 5 });
});

test("a view shows the songs, whose they are and what the reader may remove", async () => {
  const p = await party();
  await p.join(ann);
  await p.join(ben);
  await fillQueue(p);
  const view = await viewOf(p, ann);
  const startedAt = p.world.now;
  expect(view).toEqual({
    turn: 1,
    code: codeOf(p),
    name: null,
    speaker: null,
    role: "guest",
    actions: ["search", "add-song", "vote"],
    voteBlocked: null,
    current: {
      entry: "a1",
      song: aSong("a1"),
      addedBy: "Ann",
      isMine: true,
      canRemove: false,
      play: "play-1",
      isStarting: true,
      positionSeconds: 0,
      measuredAt: startedAt,
    },
    waiting: [
      { entry: "a2", song: aSong("a2"), addedBy: "Ann", isMine: true, canRemove: true },
      { entry: "b1", song: aSong("b1"), addedBy: "Ben", isMine: false, canRemove: false },
      { entry: "o1", song: aSong("o1"), addedBy: "Olga", isMine: false, canRemove: false },
      { entry: "o2", song: aSong("o2"), addedBy: "Olga", isMine: false, canRemove: false },
    ],
    vote: null,
    kept: null,
    pausedBecause: null,
    volume: 100,
    isAutoQueueOn: true,
    afterQueue: "similar-songs",
    isSpeakerOnline: true,
    endsAt: null,
    ownWaiting: { count: 1, limit: 5 },
  });
  const owners = await viewOf(p, owner);
  expect(owners.waiting.map((song) => song.canRemove)).toEqual([true, true, true, true]);
  expect(owners.current?.canRemove).toBe(false);
});
test("a guest's actions lack the owner's", async () => {
  const p = await party();
  await p.join(ann);
  const guest = (await viewOf(p, ann)).actions;
  const owners = (await viewOf(p, owner)).actions;
  for (const action of ["control-playback", "skip-directly", "move-song", "end-room"] as const) {
    expect(guest).not.toContain(action);
    expect(owners).toContain(action);
  }
  expect(owners).not.toContain("vote");
});
test("a song is starting until it sounds, and again after the player lost it", async () => {
  const p = await party();
  const w = p.world;
  for (const guest of [ann, ben]) await p.join(guest);
  await fillQueue(p);
  w.now += SECOND;
  await arrange(p, ({ room, now }) => room.reportStarted(playId("play-1"), now));
  expect((await viewOf(p, owner)).current).toMatchObject({ isStarting: false, measuredAt: w.now });
  w.now += SECOND;
  await arrange(p, ({ room, now }) => {
    room.playerLost(now);
    room.playerReturned(null, now);
  });
  expect((await viewOf(p, owner)).current).toMatchObject({
    isStarting: true,
    positionSeconds: 1,
    measuredAt: w.now,
  });
});
test("the app's own pick is nobody's, and only the owner may remove it", async () => {
  const p = await party();
  for (const guest of [ann, ben]) await p.join(guest);
  await fillQueue(p);
  await arrange(p, ({ room, now }) => {
    room.reportStarted(playId("play-1"), now);
    for (const name of ["a2", "b1", "o1", "o2"]) room.removeSong(entryId(name), owner.id);
    room.askAutoPick(entryId("auto-1"));
    expect(room.offerAutoPick(entryId("auto-1"), [video("mix")])).toMatchObject({ ok: true });
  });
  const pick = { entry: "auto-1", addedBy: null, isMine: false };
  expect((await viewOf(p, ann)).waiting).toMatchObject([{ ...pick, canRemove: false }]);
  expect((await viewOf(p, owner)).waiting).toMatchObject([{ ...pick, canRemove: true }]);
});
test("a vote shows totals to all, and a choice only to the person who made it", async () => {
  const p = await party();
  const w = p.world;
  for (const guest of [ann, ben]) await p.join(guest);
  await fillQueue(p);
  await arrange(p, ({ room, now }) => {
    expect(room.openVote(playId("play-1"), ann.id, now)).toMatchObject({ ok: true });
  });
  const vote = { closesAt: w.now + VOTE_LENGTH_MS, totals: { skip: 1, keep: 0 }, skipsNeeded: 2 };
  expect((await viewOf(p, ann)).vote).toEqual({ ...vote, mine: "skip" });
  expect((await viewOf(p, ben)).vote).toEqual({ ...vote, mine: null });
  expect((await viewOf(p, owner)).vote).toEqual({ ...vote, mine: null });
  expect((await screenOf(p)).vote).toEqual(vote);
});
test("says why a guest cannot open a vote, but never for the owner or a silent room", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  expect((await viewOf(p, ann)).voteBlocked).toBeNull();
  await fillQueueWithAnn(p);
  expect((await viewOf(p, ann)).voteBlocked).toBe("too-few-guests");
  expect((await viewOf(p, owner)).voteBlocked).toBeNull();

  w.sent.length = 0;
  await p.join(ben);
  expect(w.to(annTab)).toContainEqual({
    type: "room",
    view: expect.objectContaining({ voteBlocked: null }),
  });
  await arrange(p, ({ room, now }) => {
    room.reportStarted(playId("play-1"), now);
    room.openVote(playId("play-1"), ann.id, now);
  });
  expect((await viewOf(p, ben)).voteBlocked).toBeNull(); // running is no reason to hide it
  w.now += VOTE_LENGTH_MS;
  expect((await viewOf(p, ann)).voteBlocked).toBe("already-kept");
  expect((await viewOf(p, owner)).voteBlocked).toBeNull();
});
test("the wait between votes is not shown as a reason", async () => {
  const p = await party();
  for (const guest of [ann, ben]) await p.join(guest);
  await fillQueue(p);
  await arrange(p, ({ room, now }) => {
    room.openVote(playId("play-1"), ann.id, now);
    room.skip(playId("play-1"), owner.id);
    room.startNext(playId("play-2"), now);
    const again = room.openVote(playId("play-2"), ann.id, now + VOTE_COOLDOWN_MS - 1);
    expect(again).toEqual({ ok: false, reason: "opened-recently" });
  });
  expect((await viewOf(p, ann)).voteBlocked).toBeNull();
});
test("reading a view opens no vote", async () => {
  const p = await party();
  for (const guest of [ann, ben]) await p.join(guest);
  await fillQueue(p);
  await connectMember(p.world.deps, { room: p.room, profile: ann, isDeliberate: true });
  expect(p.world.record(p.room).room.voting).toEqual({
    current: null,
    keptPlayId: null,
    keptTotals: null,
    openedAt: [],
  });
});
test("the big screen shows the current song and the next three, and belongs to nobody", async () => {
  const p = await party();
  const w = p.world;
  for (const guest of [ann, ben]) await p.join(guest);
  await fillQueue(p);
  const { roomWrites } = w.count;
  const screen = await screenOf(p);
  expect(Object.keys(screen).sort()).toEqual([
    "code",
    "current",
    "isSpeakerOnline",
    "next",
    "pausedBecause",
    "vote",
  ]);
  expect(screen.current).toMatchObject({ play: "play-1", addedBy: "Ann" });
  expect(screen.next.map((song) => song.entry)).toEqual(["a2", "b1", "o1"]);
  for (const song of [screen.current, ...screen.next]) {
    expect(song).toMatchObject({ isMine: false, canRemove: false });
  }
  expect(w.count.roomWrites).toBe(roomWrites);
  w.now += 72 * HOUR;
  expect(await watchRoom(w.deps, p.room)).toEqual({ ok: false, reason: "room-sleeping" });
});

test("the big screen is told when the music pauses or resumes and when the speaker is lost or back", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const screen = connectionId("screen-1");
  w.open.push({ id: screen, person: "screen", room: p.room });
  const shown = () => w.to(screen).at(-1);
  const view = await screenOf(p);
  expect(view).toMatchObject({ pausedBecause: null, isSpeakerOnline: true });

  await pauseRoom(w.deps, p.from(owner.id), cur(p));
  expect(shown()).toMatchObject({ type: "screen", view: { pausedBecause: "owner" } });
  await resumeRoom(w.deps, p.from(owner.id), cur(p));
  expect(shown()).toMatchObject({ type: "screen", view: { pausedBecause: null } });
  await disconnectPlayer(w.deps, p.player());
  expect(shown()).toMatchObject({ type: "screen", view: { isSpeakerOnline: false } });
  await p.connect();
  expect(shown()).toMatchObject({ type: "screen", view: { isSpeakerOnline: true } });
});

/** Compiles only while it names every kind of event. */
const everyKind: Record<RoomEvent["type"], true> = {
  joined: true,
  "song-added": true,
  "song-removed": true,
  "song-moved": true,
  "auto-picked": true,
  "song-started": true,
  "song-skipped": true,
  "song-failed": true,
  paused: true,
  resumed: true,
  "vote-opened": true,
  "vote-closed": true,
  "auto-queue-switched": true,
  "auto-queue-rested": true,
  "auto-queue-woke": true,
  "paused-after-failures": true,
  "player-lost": true,
  "player-returned": true,
  "room-woke": true,
};

/** Makes the room itself produce every kind of event that needs no wait. */
function causeEveryEvent(p: Party): Promise<void> {
  return arrange(p, (work) => {
    const { room, now } = work;
    const done = (result: Outcome<string, Events>) => {
      if (!result.ok) throw new Error(result.reason);
      work.log(result);
    };
    const add = (name: string, by: PersonId) =>
      done(room.addSong({ entryId: entryId(name), song: aSong(name), by }));
    const play = (name: string) => {
      room.startNext(playId(name), now);
      return playId(name);
    };
    add("One", ann.id);
    const one = play("p1");
    work.log(room.reportStarted(one, now));
    add("Two", ann.id);
    add("Three", ben.id);
    done(room.moveSong(entryId("Three"), 0, owner.id));
    done(room.removeSong(entryId("Three"), ben.id));
    done(room.pause(owner.id, now));
    done(room.resume(owner.id, now));
    done(room.openVote(one, ann.id, now));
    done(room.castVote(one, ben.id, "skip", now));
    done(room.skip(play("p2"), owner.id));
    add("Four", ben.id);
    const four = play("p3");
    work.log(room.reportStarted(four, now));
    work.log(room.reportEnded(four));
    room.askAutoPick(entryId("auto"));
    done(room.offerAutoPick(entryId("auto"), [video("Mix")]));
    work.log(room.reportFailed(play("p4"), "blocked"));
    add("Five", ann.id);
    work.log(room.reportFailed(play("p5"), "blocked"));
    add("Six", ann.id);
    work.log(room.reportFailed(play("p6"), "blocked"));
    work.log(room.switchAutoQueue(false, owner.id));
    work.log(room.switchAutoQueue(true, owner.id));
    work.log(room.playerLost(now));
    work.log(room.playerReturned(null, now));
    room.fallAsleep(now);
    work.log(room.wakeUp(owner.id, playId("p7"), now));
  });
}

test("every kind of log line shows names and titles, but not who opened a vote", async () => {
  const p = await party();
  const w = p.world;
  for (const guest of [ann, ben]) await p.join(guest);
  await causeEveryEvent(p);
  w.now += 3 * HOUR; // the auto queue rests, and the owner's action wakes it
  await setVolume(w.deps, p.from(owner.id), 40);
  const page = await readActivity(w.deps, { room: p.room, person: ben.id, before: null });
  const lines = page.ok ? page.lines.map((line) => line.event).reverse() : [];
  const song = (title: string) => ({ entry: { title, videoId: aSong(title).videoId } });
  expect(lines).toEqual([
    { type: "joined", person: "Olga", isMine: false },
    { type: "joined", person: "Ann", isMine: false },
    { type: "joined", person: "Ben", isMine: true },
    { type: "song-added", ...song("One"), by: "Ann", isMine: false },
    { type: "song-started", ...song("One") },
    { type: "song-added", ...song("Two"), by: "Ann", isMine: false },
    { type: "song-added", ...song("Three"), by: "Ben", isMine: true },
    { type: "song-moved", ...song("Three"), by: "Olga", isMine: false },
    { type: "song-removed", ...song("Three"), by: "Ben", isMine: true },
    { type: "paused", by: "Olga", isMine: false },
    { type: "resumed", by: "Olga", isMine: false },
    { type: "vote-opened" },
    { type: "vote-closed", result: "skip", totals: { skip: 2, keep: 0 } },
    { type: "song-skipped", ...song("One"), by: null, isMine: false },
    { type: "song-skipped", ...song("Two"), by: "Olga", isMine: false },
    { type: "song-added", ...song("Four"), by: "Ben", isMine: true },
    { type: "song-started", ...song("Four") },
    { type: "auto-picked", ...song("Mix") },
    { type: "song-failed", ...song("Mix"), why: "blocked" },
    { type: "song-added", ...song("Five"), by: "Ann", isMine: false },
    { type: "song-failed", ...song("Five"), why: "blocked" },
    { type: "song-added", ...song("Six"), by: "Ann", isMine: false },
    { type: "song-failed", ...song("Six"), why: "blocked" },
    { type: "paused-after-failures" },
    { type: "auto-queue-switched", enabled: false, by: "Olga", isMine: false },
    { type: "auto-queue-switched", enabled: true, by: "Olga", isMine: false },
    { type: "player-lost" },
    { type: "player-returned" },
    { type: "room-woke", by: "Olga", isMine: false },
    { type: "auto-queue-rested" },
    { type: "auto-queue-woke" },
  ]);
  expect(new Set(lines.map((line) => line.type))).toEqual(new Set(Object.keys(everyKind)));
});
test("the line for an opened vote names nobody, live or read back, but the room remembers", async () => {
  const p = await party();
  const w = p.world;
  for (const guest of [ann, ben]) await p.join(guest);
  await fillQueue(p);
  w.sent.length = 0;
  await arrange(p, (work) => {
    const opened = work.room.openVote(playId("play-1"), ann.id, work.now);
    if (!opened.ok) throw new Error(opened.reason);
    work.log(opened);
  });
  const live = w.to(connectionId("tab-sub-ben")).filter((message) => message.type === "log");
  const page = await readActivity(w.deps, { room: p.room, person: ben.id, before: null });
  const read = page.ok ? page.lines.slice(0, 1) : [];
  const line = { cursor: 4, at: w.now, event: { type: "vote-opened" } };
  expect(live).toEqual([{ type: "log", lines: [line] }]);
  expect(read).toEqual([line]);
  for (const secret of [ann.name, ann.id]) {
    expect(JSON.stringify([live, read])).not.toContain(secret);
  }
  expect(w.rooms.get(p.room)?.log.at(-1)?.event).toEqual({ type: "vote-opened", by: ann.id });
});
test("of 501 entries the newest 500 are kept, and older pages stay right as new ones arrive", async () => {
  const p = await party(); // the owner's joining is entry 1
  const w = p.world;
  const paused: RoomEvent = { type: "paused", by: owner.id };
  await log(p, ...Array.from({ length: LOG_ENTRIES_KEPT }, () => paused));
  const read = async (before: number | null) => {
    const page = await readActivity(w.deps, { room: p.room, person: owner.id, before });
    if (!page.ok) throw new Error(page.reason);
    return page.lines.map((line) => line.cursor);
  };
  const down = (from: number, to: number) =>
    Array.from({ length: from - to + 1 }, (_, index) => from - index);
  expect(down(501, 452)).toHaveLength(LOG_PAGE_SIZE);
  expect(await read(null)).toEqual(down(501, 452));
  const kept = w.rooms.get(p.room)?.log.map((entry) => entry.cursor) ?? [];
  expect([kept.length, kept[0], kept.at(-1)]).toEqual([LOG_ENTRIES_KEPT, 2, 501]);
  expect(await read(52)).toEqual(down(51, 2));
  expect(await read(2)).toEqual([]);
  await log(p, paused);
  expect(await read(452)).toEqual(down(451, 402));
});
test("someone joining while the log is read appears on the next reading", async () => {
  const p = await party();
  const w = p.world;
  const { rooms } = w.deps;
  let isFirst = true;
  const deps = {
    ...w.deps,
    rooms: {
      ...rooms,
      readLog: async (...args: Parameters<typeof rooms.readLog>) => {
        if (isFirst) await p.join(ann);
        isFirst = false;
        return rooms.readLog(...args);
      },
    },
  };
  const read = () => readActivity(deps, { room: p.room, person: owner.id, before: null });
  expect(await read()).toMatchObject({ ok: true, lines: [{ cursor: 1 }] });
  expect(await read()).toMatchObject({ ok: true, lines: [{ cursor: 2 }, { cursor: 1 }] });
});
test("only reading the activity reads the log, once, and it is not activity", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await setVolume(w.deps, p.from(owner.id), 40);
  await connectMember(w.deps, { room: p.room, profile: ann, isDeliberate: true });
  await watchRoom(w.deps, p.room);
  await closeTab(p, ann.id, "tab-sub-ann");
  expect(w.count.logReads).toBe(0);
  const before = w.record(p.room);
  const { roomWrites } = w.count;
  w.now += MINUTE;
  await readActivity(w.deps, { room: p.room, person: ann.id, before: null });
  expect(w.count).toMatchObject({ logReads: 1, roomWrites });
  expect(w.record(p.room)).toEqual(before);
});
test("another room's pages are sent nothing, and its log stays its own", async () => {
  const p = await party();
  const w = p.world;
  const second = playerId("speaker-2");
  w.online.add(second);
  const offer = await offerPairingCode(w.deps, second);
  if (!offer.ok) throw new Error(offer.reason);
  await pairPlayer(w.deps, { by: ben.id, code: offer.code, attemptKey: attemptKey("key-Ben") });
  const started = await w.start(ben);
  if (!started.ok) throw new Error(started.reason);
  const other = new Party(w, started.room);
  await other.join(ben);
  w.sent.length = 0;
  await p.join(ann);
  await setVolume(w.deps, p.from(owner.id), 40);
  expect(w.to(annTab)).not.toEqual([]);
  expect(w.to(connectionId("tab-sub-ben"))).toEqual([]);
  const page = await readActivity(w.deps, { room: other.room, person: ben.id, before: null });
  expect(page).toMatchObject({ ok: true, lines: [{ event: { type: "joined", person: "Ben" } }] });
  expect(await readActivity(w.deps, { room: other.room, person: ann.id, before: null })).toEqual({
    ok: false,
    reason: "not-a-member",
  });
});

test("a line is marked as the reader's own, live and read back, and for nobody else", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.join(ben);
  w.sent.length = 0;
  await arrange(p, (work) => {
    const added = work.room.addSong({
      entryId: entryId("mine"),
      song: aSong("Mine"),
      by: ann.id,
    });
    if (!added.ok) throw new Error(added.reason);
    work.log(added);
  });
  const song = { title: "Mine", videoId: aSong("Mine").videoId };
  const line = (isMine: boolean) => ({
    type: "log" as const,
    lines: [
      {
        cursor: w.rooms.get(p.room)?.log.at(-1)?.cursor,
        at: w.now,
        event: { type: "song-added" as const, entry: song, by: "Ann", isMine },
      },
    ],
  });
  expect(w.to(connectionId("tab-sub-ann"))).toContainEqual(line(true));
  expect(w.to(connectionId("tab-sub-ben"))).toContainEqual(line(false));
  expect(w.to(connectionId("tab-sub-owner"))).toContainEqual(line(false));
  const asAnn = await readActivity(w.deps, { room: p.room, person: ann.id, before: null });
  const asBen = await readActivity(w.deps, { room: p.room, person: ben.id, before: null });
  expect(asAnn.ok && asAnn.lines[0]).toEqual(line(true).lines[0]);
  expect(asBen.ok && asBen.lines[0]).toEqual(line(false).lines[0]);
});
test("a skip by the vote is nobody's, also when the owner is called vote", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await connectMember(w.deps, {
    room: p.room,
    profile: { ...owner, name: "vote" },
    isDeliberate: true,
  });
  w.sent.length = 0;
  const entry = { id: entryId("e1"), song: aSong("One"), addedBy: ann.id };
  await log(
    p,
    { type: "song-skipped", entry, by: owner.id },
    { type: "song-skipped", entry, by: "vote" },
  );
  for (const [person, isMine] of [
    [owner.id, true],
    [ann.id, false],
  ] as const) {
    const skips = [
      { by: "vote", isMine },
      { by: null, isMine: false },
    ];
    const live = w.to(connectionId(`tab-${person}`)).filter(({ type }) => type === "log");
    const lines = live.flatMap((message) => (message.type === "log" ? message.lines : []));
    expect(lines.map(({ event }) => event)).toMatchObject(skips);
    const page = await readActivity(w.deps, { room: p.room, person, before: null });
    const read = page.ok ? page.lines.slice(0, 2).reverse() : [];
    expect(read.map(({ event }) => event)).toMatchObject(skips);
  }
});
test("the line for an opened vote does not say it is the reader's own", async () => {
  const p = await party();
  const w = p.world;
  for (const guest of [ann, ben]) await p.join(guest);
  await fillQueue(p);
  w.sent.length = 0;
  await arrange(p, (work) => {
    const opened = work.room.openVote(playId("play-1"), ann.id, work.now);
    if (!opened.ok) throw new Error(opened.reason);
    work.log(opened);
  });
  const live = w.to(connectionId("tab-sub-ann")).filter((message) => message.type === "log");
  const page = await readActivity(w.deps, { room: p.room, person: ann.id, before: null });
  const read = page.ok ? page.lines.slice(0, 1) : [];
  expect(live).toEqual([
    { type: "log", lines: [{ cursor: 4, at: w.now, event: { type: "vote-opened" } }] },
  ]);
  expect(read).toEqual([{ cursor: 4, at: w.now, event: { type: "vote-opened" } }]);
  expect(JSON.stringify([live, read])).not.toContain("isMine");
});
test("a page of the log says whether the room keeps older lines", async () => {
  const paused: RoomEvent = { type: "paused", by: owner.id };
  const read = async (p: Party, before: number | null) => {
    const page = await readActivity(p.world.deps, { room: p.room, person: owner.id, before });
    if (!page.ok) throw new Error(page.reason);
    return page;
  };
  const empty = await party();
  expect(await read(empty, 1)).toMatchObject({ lines: [], hasOlder: false });

  const fifty = await party();
  await log(fifty, ...Array.from({ length: 49 }, () => paused));
  expect(await read(fifty, null)).toMatchObject({ hasOlder: false });
  expect((await read(fifty, null)).lines).toHaveLength(LOG_PAGE_SIZE);

  const fiftyOne = await party();
  await log(fiftyOne, ...Array.from({ length: 50 }, () => paused));
  const newest = await read(fiftyOne, null);
  expect(newest).toMatchObject({ hasOlder: true });
  expect(newest.lines.at(-1)?.cursor).toBe(2);
  expect(await read(fiftyOne, 2)).toMatchObject({
    lines: [{ cursor: 1 }],
    hasOlder: false,
  });

  const many = await party();
  await log(many, ...Array.from({ length: LOG_ENTRIES_KEPT }, () => paused));
  expect(await read(many, null)).toMatchObject({ hasOlder: true });
  const last = await read(many, 52);
  expect(last.lines.map((line) => line.cursor)).toEqual(
    Array.from({ length: LOG_PAGE_SIZE }, (_, index) => 51 - index),
  );
  expect(last.lines.at(-1)?.cursor).toBe(2);
  expect(last.hasOlder).toBe(false);
  expect(await read(many, 2)).toMatchObject({ lines: [], hasOlder: false });
});

/** Like fillQueue, while Ann is the only guest. */
function fillQueueWithAnn(p: Party): Promise<void> {
  return arrange(p, ({ room, now }) => {
    room.addSong({ entryId: entryId("a1"), song: aSong("a1"), by: ann.id });
    room.startNext(playId("play-1"), now);
  });
}
