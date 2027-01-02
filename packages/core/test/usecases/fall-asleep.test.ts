import { expect, test } from "vitest";
import { attemptKey, commandId, connectionId, entryId } from "../../src/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { parsePlayerName } from "../../src/domain/player-name.ts";
import { addSong } from "../../src/usecases/add-song.ts";
import { castVote } from "../../src/usecases/cast-vote.ts";
import { connectMember } from "../../src/usecases/connect-member.ts";
import { disconnectMember } from "../../src/usecases/disconnect-member.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { endRoom } from "../../src/usecases/end-room.ts";
import { joinRoom } from "../../src/usecases/join-room.ts";
import type { MemberRequest } from "../../src/usecases/messages.ts";
import { moveSong } from "../../src/usecases/move-song.ts";
import { namePlayer } from "../../src/usecases/name-player.ts";
import { openVote } from "../../src/usecases/open-vote.ts";
import { pauseRoom } from "../../src/usecases/pause-room.ts";
import { removeSong } from "../../src/usecases/remove-song.ts";
import { reportEnded } from "../../src/usecases/report-ended.ts";
import { reportPosition } from "../../src/usecases/report-position.ts";
import { reportStarted } from "../../src/usecases/report-started.ts";
import { resumeRoom } from "../../src/usecases/resume-room.ts";
import { searchSongs } from "../../src/usecases/search-songs.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { skipSong } from "../../src/usecases/skip-song.ts";
import { switchAutoQueue } from "../../src/usecases/switch-auto-queue.ts";
import { HOUR, MINUTE, SECOND } from "../domain/builders.ts";
import {
  ann,
  atEveryStop,
  ben,
  cur,
  owner,
  type Party,
  PLAYER,
  party,
  tabOf,
  video,
  type World,
} from "./world.ts";

const DAY = 24 * HOUR;
const ownerTab = tabOf(owner.id);
const annTab = tabOf(ann.id);
const sleeping = { ok: false, reason: "room-sleeping" };
const stale = { ok: false, reason: "stale-confirmation" };

/** One plays and two wait. The last thing anyone does is setting the volume, one minute later. */
async function playing(): Promise<Party> {
  const p = await party();
  const { world: w } = p;
  await p.join(ann);
  for (const name of ["One", "Two", "Three"]) await p.add(ann.id, name);
  await reportStarted(w.deps, p.player(), cur(p));
  await switchAutoQueue(w.deps, p.from(owner.id), false);
  w.now += MINUTE;
  await setVolume(w.deps, p.from(owner.id), 40);
  return p;
}

async function asleep(): Promise<Party> {
  const p = await playing();
  await p.world.advance(3 * DAY);
  expect(p.world.record(p.room)).toMatchObject({ turn: 2, holdsPlace: false });
  return p;
}

function places(w: World) {
  const { rooms, sleeping: asleepRooms } = w.registry.registry.openRooms;
  return {
    open: rooms.map(({ id, turn }) => ({ id, turn })),
    sleeping: asleepRooms.map(({ id, turn }) => ({ id, turn })),
  };
}

const eventsOf = (p: Party) => (p.world.rooms.get(p.room)?.log ?? []).map(({ event }) => event);

test("after 3 quiet days a room sleeps with its songs, people, activity, volume and setting", async () => {
  const p = await playing();
  const w = p.world;
  const before = w.record(p.room);
  const log = eventsOf(p);
  await w.advance(3 * DAY - 1);
  expect(p.turn).toBe(1);
  await w.advance(1);

  const { room, ...record } = w.record(p.room);
  expect(record).toMatchObject({
    turn: 2,
    holdsPlace: false,
    player: null,
    isClosing: false,
    lookups: [],
    results: [],
  });
  const { id, code, members, volume, autoQueue, lastActivityAt } = before.room;
  expect(room).toMatchObject({ id, code, members, volume, autoQueue, lastActivityAt });
  expect(room.playback.queue).toEqual(before.room.playback.queue);
  expect(room.playback.current?.entry.song.title).toBe("One");
  expect(volume).toBe(40);
  expect(autoQueue.isEnabled).toBe(false);
  expect(eventsOf(p)).toEqual(log);
  expect(places(w)).toEqual({ open: [], sleeping: [{ id, turn: 2 }] });
});
test("after 3 days without its speaker a room sleeps", async () => {
  const p = await playing();
  const w = p.world;
  w.now += HOUR;
  await disconnectPlayer(w.deps, p.player());
  await w.advance(2 * DAY);
  await setVolume(w.deps, p.from(owner.id), 50);
  await w.advance(DAY - 1);
  expect(p.turn).toBe(1);
  await w.advance(1);
  expect(p.turn).toBe(2);
});
test("the speaker is told to stop, and every page sees that the room sleeps", async () => {
  const p = await playing();
  const w = p.world;
  const keptUntil = w.now + 30 * DAY;
  w.sent.length = 0;
  await w.advance(3 * DAY);
  expect(w.to(PLAYER)).toEqual([{ type: "room-ended" }]);
  const view = { code: w.record(p.room).room.code, name: null, owner: "Olga", songs: 3, keptUntil };
  expect(w.to(ownerTab)).toEqual([
    {
      type: "sleeping",
      view: { ...view, role: "owner", speaker: p.player().pairing, turn: 2 },
    },
  ]);
  expect(w.to(annTab)).toEqual([
    { type: "sleeping", view: { ...view, role: "guest", speaker: null, turn: 2 } },
  ]);
});
test("falling asleep, stopped anywhere, ends asleep without a place by saved wake-ups alone", async () => {
  const setUp = async () => {
    const p = await playing();
    await p.world.advance(3 * DAY - 1);
    const { code, lastActivityAt } = p.world.record(p.room).room;
    p.world.sent.length = 0;
    return { world: p.world, p, code, keptUntil: lastActivityAt + 30 * DAY };
  };
  type State = Awaited<ReturnType<typeof setUp>>;
  const stops = await atEveryStop(
    setUp,
    ({ world }: State) => world.advance(1),
    async ({ world: w, p, code, keptUntil }) => {
      await w.advance(CLEANUP_RETRY_MS);
      const record = w.record(p.room);
      expect(record).toMatchObject({ turn: 2, holdsPlace: false, player: null, room: { code } });
      expect(w.rooms.get(p.room)?.wakeAt).toBe(keptUntil);
      expect(places(w)).toEqual({ open: [], sleeping: [{ id: p.room, turn: 2 }] });
      expect(w.to(PLAYER)).toContainEqual({ type: "room-ended" });
      for (const tab of [ownerTab, annTab]) {
        expect(w.to(tab).at(-1)).toMatchObject({ type: "sleeping", view: { keptUntil } });
      }
    },
  );
  expect(stops).toBeGreaterThanOrEqual(6);
});
test("a sleeping room without pages neither reads nor writes until its last day", async () => {
  const p = await asleep();
  const w = p.world;
  w.open.length = 0;
  const before = { ...w.count };
  await w.advance(26 * DAY);
  expect(w.count).toEqual(before);
  expect(p.turn).toBe(2);
});
test("a sleeping room is gone 30 days after its last activity, with its code", async () => {
  const p = await asleep();
  const w = p.world;
  const { code, lastActivityAt } = w.record(p.room).room;
  await w.advance(lastActivityAt + 30 * DAY - w.now - 1);
  expect(w.rooms.has(p.room)).toBe(true);
  await w.advance(1);
  expect(w.rooms.size).toBe(0);
  expect(places(w)).toEqual({ open: [], sleeping: [] });
  expect(w.to(ownerTab).at(-1)).toEqual({ type: "room-ended" });
  const again = { code, attemptKey: attemptKey("late"), profile: ann };
  expect(await joinRoom(w.deps, again)).toEqual({ ok: false, reason: "no-such-room" });
});
test("a room that nobody looked at for 30 days ends at once", async () => {
  const p = await playing();
  const w = p.world;
  w.now += 31 * DAY;
  expect(await setVolume(w.deps, p.from(owner.id), 10)).toEqual({
    ok: false,
    reason: "room-ended",
  });
  expect(w.rooms.size).toBe(0);
  expect(places(w)).toEqual({ open: [], sleeping: [] });
});

/** What opening and closing Ann's page once costs. */
async function visit(p: Party): Promise<{ reads: number; writes: number }> {
  const { world: w, room } = p;
  const before = { ...w.count };
  const connection = connectionId("tab-again");
  w.open.push({ id: connection, person: ann.id, room });
  const opened = await connectMember(w.deps, { room, profile: ann, isDeliberate: true });
  expect(opened.ok).toBe(true);
  w.open.pop();
  await disconnectMember(w.deps, { room, person: ann.id, connection });
  expect(w.count.registryReads).toBe(before.registryReads);
  return {
    reads: w.count.roomReads - before.roomReads,
    writes: w.count.roomWrites - before.roomWrites,
  };
}

test("opening its page does not keep a sleeping room longer, and costs no more than in an open room", async () => {
  const open = await playing();
  open.world.open.length = 0;
  await disconnectMember(open.world.deps, { room: open.room, person: ann.id, connection: annTab });
  const cost = await visit(open);

  const p = await asleep();
  const w = p.world;
  w.open.length = 0;
  await disconnectMember(w.deps, { room: p.room, person: ann.id, connection: annTab });
  const { lastActivityAt } = w.record(p.room).room;
  const wakeAt = w.rooms.get(p.room)?.wakeAt;
  w.now += DAY;
  const asleepCost = await visit(p);
  expect(asleepCost.reads).toBeLessThanOrEqual(cost.reads);
  expect(asleepCost.writes).toBeLessThanOrEqual(cost.writes);
  expect(w.record(p.room).room.lastActivityAt).toBe(lastActivityAt);
  expect(w.rooms.get(p.room)?.wakeAt).toBe(wakeAt);
});
test("a page opened while the room sleeps gets the sleeping view", async () => {
  const p = await asleep();
  const opened = await p.openTab(ann, connectionId("tab-again"));
  expect(opened).toMatchObject({
    ok: true,
    shown: { type: "sleeping", view: { role: "guest", songs: 3 } },
    results: null,
  });
});

/** Every action a member can take on the music, on whatever is there. */
function musicActions(p: Party): [string, (from: MemberRequest) => Promise<unknown>][] {
  const { deps } = p.world;
  const play = cur(p);
  const entry = p.world.record(p.room).room.playback.queue.entries[0]?.id ?? entryId("none");
  const pick = { lookup: commandId("any"), videoId: video("One").videoId };
  return [
    ["search", (from) => searchSongs(deps, from, "a song")],
    ["add", (from) => addSong(deps, from, pick)],
    ["remove", (from) => removeSong(deps, from, entry)],
    ["move", (from) => moveSong(deps, from, entry, 1)],
    ["skip", (from) => skipSong(deps, from, play)],
    ["pause", (from) => pauseRoom(deps, from, play)],
    ["resume", (from) => resumeRoom(deps, from, play)],
    ["volume", (from) => setVolume(deps, from, 10)],
    ["auto queue", (from) => switchAutoQueue(deps, from, true)],
    ["open a vote", (from) => openVote(deps, from, play)],
    ["vote", (from) => castVote(deps, from, play, "skip")],
  ];
}

test("nobody can change the music of a sleeping room", async () => {
  const p = await asleep();
  const before = p.world.record(p.room);
  for (const [what, act] of musicActions(p)) {
    for (const turn of [1, 2]) {
      for (const { id } of [owner, ann]) {
        expect(await act(p.from(id, tabOf(id), turn)), what).toEqual(sleeping);
      }
    }
  }
  expect(p.world.record(p.room)).toEqual(before);
  expect(p.world.to(PLAYER).filter(({ type }) => type === "playback").length).toBeGreaterThan(0);
});
test("an action from another turn changes neither the queue nor the last activity", async () => {
  const p = await playing();
  p.world.now += MINUTE;
  const before = p.world.record(p.room);
  for (const [what, act] of musicActions(p)) {
    expect(await act(p.from(owner.id, ownerTab, 3)), what).toEqual(stale);
  }
  expect(p.world.record(p.room)).toEqual(before);
});
test("its owner ends a sleeping room, a guest cannot", async () => {
  const p = await asleep();
  const w = p.world;
  w.now += HOUR;
  const before = w.record(p.room);
  expect(await endRoom(w.deps, p.from(ann.id))).toEqual({ ok: false, reason: "forbidden" });
  expect(w.record(p.room)).toEqual(before);
  expect(await endRoom(w.deps, p.from(owner.id))).toEqual({ ok: true });
  expect(w.rooms.size).toBe(0);
  expect(places(w)).toEqual({ open: [], sleeping: [] });
  expect(w.to(annTab).at(-1)).toEqual({ type: "room-ended" });
});
test("an ending confirmed while the room was open does not end its sleep, and the other way round", async () => {
  const p = await asleep();
  const before = p.world.record(p.room);
  expect(await endRoom(p.world.deps, p.from(owner.id, ownerTab, 1))).toEqual(stale);
  expect(p.world.record(p.room)).toEqual(before);

  const open = await playing();
  expect(await endRoom(open.world.deps, open.from(owner.id, ownerTab, 2))).toEqual(stale);
  expect(open.world.record(open.room).isClosing).toBe(false);

  // It falls asleep just as the owner agrees to end it.
  const due = await playing();
  due.world.now += 3 * DAY;
  expect(await endRoom(due.world.deps, due.from(owner.id, ownerTab, 1))).toEqual(stale);
  expect(due.turn).toBe(2);
});
test.each(["ends", "expires"])(
  "a sleeping room, stopped anywhere while it %s, is gone by saved wake-ups alone",
  async (how) => {
    const setUp = async () => {
      const p = await asleep();
      const { lastActivityAt } = p.world.record(p.room).room;
      if (how === "expires") await p.world.advance(lastActivityAt + 30 * DAY - p.world.now - 1);
      return { world: p.world, p };
    };
    type State = Awaited<ReturnType<typeof setUp>>;
    const stops = await atEveryStop(
      setUp,
      ({ world, p }: State) =>
        how === "ends" ? endRoom(world.deps, p.from(owner.id)) : world.advance(1),
      async ({ world: w, p }) => {
        const hasBegun = w.rooms.get(p.room)?.record.isClosing !== false;
        await w.advance(how === "ends" ? CLEANUP_RETRY_MS : CLEANUP_RETRY_MS + 1);
        const isLeft = how === "ends" && !hasBegun;
        expect(w.rooms.has(p.room)).toBe(isLeft);
        expect(places(w).sleeping).toHaveLength(isLeft ? 1 : 0);
        expect(places(w).open).toEqual([]);
      },
    );
    expect(stops).toBeGreaterThanOrEqual(5);
  },
);
test("a former member gets in by the code, a stranger is told that it sleeps, and no wrong code is counted", async () => {
  const p = await asleep();
  const w = p.world;
  const { code } = w.record(p.room).room;
  const before = w.record(p.room);
  const enter = (profile: Profile) =>
    joinRoom(w.deps, { code, attemptKey: attemptKey(profile.name), profile });
  expect(await enter(ann)).toEqual({ ok: true, room: p.room });
  expect(await enter(ben)).toEqual(sleeping);
  expect(w.registry.registry.wrongRoomCodes.failures).toEqual([]);
  expect(w.record(p.room).room.members.members.map(({ name }) => name)).toEqual(["Olga", "Ann"]);
  expect(w.record(p.room).room.lastActivityAt).toBe(before.room.lastActivityAt);
  expect(eventsOf(p).filter(({ type }) => type === "joined")).toHaveLength(2);
});
test("a new name reaches a sleeping room", async () => {
  const p = await asleep();
  const w = p.world;
  const parsed = parsePlayerName("IT");
  if (!parsed.ok) throw new Error(parsed.reason);
  const { lastActivityAt } = w.record(p.room).room;
  expect(await namePlayer(w.deps, owner.id, p.player().pairing, parsed.name)).toEqual({ ok: true });
  expect(w.record(p.room)).toMatchObject({ name: "IT", turn: 2, room: { lastActivityAt } });
  expect(w.to(annTab).at(-1)).toMatchObject({ type: "sleeping", view: { name: "IT" } });
});
test("an unreachable room ends in place of sleeping", async () => {
  const p = await playing();
  const w = p.world;
  const { openRooms } = w.registry.registry;
  w.registry = {
    ...w.registry,
    registry: { ...w.registry.registry, openRooms: { ...openRooms, rooms: [] } },
  };
  await w.advance(3 * DAY);
  expect(w.rooms.size).toBe(0);
  expect(w.to(ownerTab).at(-1)).toEqual({ type: "room-ended" });
});
test("a late report from before changes nothing", async () => {
  const p = await playing();
  const w = p.world;
  const play = cur(p);
  w.isRegistryDown = true; // so that the room still remembers its speaker
  await w.advance(3 * DAY);
  w.isRegistryDown = false;
  const before = w.record(p.room);
  expect(before).toMatchObject({ turn: 2, holdsPlace: true, player: PLAYER });
  expect(await reportEnded(w.deps, p.player(), play)).toEqual(sleeping);
  expect(await reportPosition(w.deps, p.player(), { play, seconds: 1, number: 9 })).toEqual(
    sleeping,
  );
  expect(await p.connect()).toEqual(sleeping);
  expect(w.record(p.room).room).toEqual(before.room);
});
test("a sleep that cannot free its place tries again until it can", async () => {
  const p = await playing();
  const w = p.world;
  w.isRegistryDown = true;
  await w.advance(3 * DAY + 5 * CLEANUP_RETRY_MS + SECOND);
  expect(w.record(p.room)).toMatchObject({ turn: 2, holdsPlace: true });
  expect(places(w).open).toHaveLength(1);
  w.isRegistryDown = false;
  await w.advance(CLEANUP_RETRY_MS);
  expect(w.record(p.room)).toMatchObject({ turn: 2, holdsPlace: false, player: null });
  expect(places(w)).toEqual({ open: [], sleeping: [{ id: p.room, turn: 2 }] });
});
test("an ending that was saved before is carried out", async () => {
  const p = await playing();
  const w = p.world;
  const saved = w.rooms.get(p.room);
  if (saved === undefined) throw new Error("No room");
  const { turn: _turn, holdsPlace: _holdsPlace, ...record } = saved.record;
  w.rooms.set(p.room, { ...saved, record: { ...record, isClosing: true }, wakeAt: w.now + SECOND });
  await w.advance(MINUTE);
  expect(w.rooms.size).toBe(0);
  expect(places(w)).toEqual({ open: [], sleeping: [] });
});
