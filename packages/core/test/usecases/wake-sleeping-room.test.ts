import { expect, test } from "vitest";
import { attemptKey, connectionId, type PlayerId, playerId } from "../../src/domain/ids.ts";
import {
  CLEANUP_RETRY_MS,
  FAILURES_BEFORE_PAUSE,
  MAX_OPEN_ROOMS,
} from "../../src/domain/limits.ts";
import type { Seen } from "../../src/domain/open-rooms.ts";
import { parsePlayerName } from "../../src/domain/player-name.ts";
import { connectPlayer } from "../../src/usecases/connect-player.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { joinRoom } from "../../src/usecases/join-room.ts";
import type { Deps } from "../../src/usecases/messages.ts";
import { namePlayer } from "../../src/usecases/name-player.ts";
import { readSpeakers } from "../../src/usecases/read-speakers.ts";
import { reportFailed } from "../../src/usecases/report-failed.ts";
import { reportPosition } from "../../src/usecases/report-position.ts";
import { reportStarted } from "../../src/usecases/report-started.ts";
import { resumeRoom } from "../../src/usecases/resume-room.ts";
import { routePlayer } from "../../src/usecases/route-player.ts";
import { sleepPlace } from "../../src/usecases/sleep-place.ts";
import { startRoom } from "../../src/usecases/start-room.ts";
import { unpairPlayer } from "../../src/usecases/unpair-player.ts";
import { wakeRoom } from "../../src/usecases/wake-room.ts";
import { HOUR, SECOND } from "../domain/builders.ts";
import {
  ann,
  atEveryStop,
  ben,
  cur,
  follow,
  owner,
  type Party,
  PLAYER,
  paired,
  party,
  speaker,
  tabOf,
  typed,
  video,
  type World,
} from "./world.ts";

const DAY = 24 * HOUR;
const second = playerId("speaker-2");
const PLAYER_2 = connectionId("player-2");
const stale = { ok: false, reason: "stale-confirmation" };

/** One was playing at 70 seconds and two wait. */
async function playing(): Promise<Party> {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  for (const name of ["One", "Two", "Three"]) await p.add(ann.id, name);
  await reportStarted(w.deps, p.player(), cur(p));
  w.now += 70 * SECOND;
  await reportPosition(w.deps, p.player(), { number: 1, play: cur(p), seconds: 70 });
  return p;
}

async function asleep(): Promise<Party> {
  const p = await playing();
  await p.world.advance(3 * DAY);
  expect(p.turn).toBe(2);
  p.world.sent.length = 0;
  p.world.notices.length = 0;
  return p;
}

/** Presses Wake or Start beside this person's speaker. */
function press(
  w: World,
  wakes: Seen | null,
  more: { on?: PlayerId; sleeps?: Seen | null; deps?: Deps } = {},
) {
  const pairing = w.pairing(owner, more.on ?? speaker);
  return startRoom(more.deps ?? w.deps, owner, { pairing, wakes, sleeps: more.sleeps ?? null });
}

function places(w: World) {
  const { rooms, sleeping } = w.registry.registry.openRooms;
  const seen = ({ id, turn }: Seen) => ({ id, turn });
  return { open: rooms.map(seen), sleeping: sleeping.map(seen) };
}

const eventsOf = (p: Party) => (p.world.rooms.get(p.room)?.log ?? []).map(({ event }) => event);
const wokenCount = (p: Party) => eventsOf(p).filter(({ type }) => type === "room-woke").length;
const shown = (w: World) => readSpeakers(w.deps, owner.id);

function held<T = void>() {
  let release: (value: T) => void = () => {};
  const until = new Promise<T>((done) => {
    release = done;
  });
  return { until, release };
}

/** Holds the request to the room back. `reached` says that it is on its way. */
function slowWaking(w: World) {
  const gate = held();
  const reached = held();
  const { roomSteps } = w.deps;
  const wake: typeof roomSteps.wake = async (open, by) => {
    reached.release();
    await gate.until;
    return roomSteps.wake(open, by);
  };
  const deps = w.with({ roomSteps: { ...roomSteps, wake } });
  return { deps, reached: reached.until, deliver: gate.release };
}

test("the owner wakes the room: same ID, code, songs, people and activity, and the activity says who", async () => {
  const p = await asleep();
  const w = p.world;
  const before = w.record(p.room).room;
  const log = eventsOf(p);
  expect(await press(w, p.seen)).toEqual({ ok: true, room: p.room });

  const { room, ...record } = w.record(p.room);
  expect(record).toMatchObject({ turn: 3, holdsPlace: false, player: null, hasHadPlayer: false });
  const { code, members, volume, autoQueue } = before;
  expect(room).toMatchObject({ id: p.room, code, members, volume });
  expect(room.autoQueue).toEqual({ ...autoQueue, isResting: false });
  expect(room.lastActivityAt).toBe(w.now);
  expect(p.waiting).toEqual(["Two", "Three"]);
  expect(eventsOf(p)).toEqual([...log, { type: "room-woke", by: owner.id }]);
  expect(places(w)).toEqual({ open: [{ id: p.room, turn: 3 }], sleeping: [] });
  for (const tab of [tabOf(owner.id), tabOf(ann.id)]) {
    expect(w.to(tab)).toContainEqual(
      expect.objectContaining({ type: "room", view: expect.objectContaining({ turn: 3 }) }),
    );
  }
  expect(await shown(w)).toMatchObject([{ room: { id: p.room, turn: 3 }, sleeping: null }]);
});
test("the speaker is asked for the current song as a new play from where it stopped", async () => {
  const p = await playing();
  const w = p.world;
  await disconnectPlayer(w.deps, p.player());
  await w.advance(3 * DAY);
  const before = cur(p);
  w.notices.length = 0;
  await press(w, p.seen);
  expect(w.notices).toEqual([{ player: speaker, notice: { type: "go-to-room", room: p.room } }]);
  await p.connect(null, PLAYER_2);
  const [asked] = w.playback(PLAYER_2);
  expect(asked).toMatchObject({ isPaused: false, play: { fromSeconds: 70 } });
  expect(asked?.play?.videoId).toBe(video("One").videoId);
  expect(asked?.play?.id).not.toBe(before);
});
test("waking, stopped anywhere, goes the way that the room had taken", async () => {
  const setUp = async () => {
    const p = await asleep();
    const { code } = p.world.record(p.room).room;
    return { world: p.world, p, code, keptUntil: p.world.rooms.get(p.room)?.wakeAt };
  };
  const seen = new Set<boolean>();
  const stops = await atEveryStop(
    setUp,
    ({ world, p }) => press(world, { id: p.room, turn: 2 }),
    async ({ world: w, p, code, keptUntil }) => {
      const isAccepted = p.turn === 3;
      seen.add(isAccepted);
      await w.advance(2 * CLEANUP_RETRY_MS);
      expect(w.registry.starting).toEqual([]);
      expect(w.registry.telling).toBeUndefined();
      expect(w.record(p.room).room.code).toBe(code);
      const here = { id: p.room, turn: p.turn };
      if (!isAccepted) {
        expect(p.turn % 2).toBe(0);
        expect(places(w)).toEqual({ open: [], sleeping: [here] });
        expect(w.rooms.get(p.room)?.wakeAt).toBe(keptUntil);
        expect(wokenCount(p)).toBe(0);
        expect(w.notices).toEqual([]);
        return;
      }
      expect(places(w)).toEqual({ open: [here], sleeping: [] });
      expect(wokenCount(p)).toBe(1);
      expect(w.notices).toContainEqual({
        player: speaker,
        notice: { type: "go-to-room", room: p.room },
      });
      await p.connect(null, PLAYER_2);
      expect(follow(w.playback(PLAYER_2))).toMatchObject({ started: [cur(p)], isPaused: false });
      expect(w.playback(PLAYER)).toEqual([]);
      for (const person of [owner, ann]) {
        const views = w.to(tabOf(person.id)).filter(({ type }) => type !== "log");
        expect(views.at(-1)).toMatchObject({ type: "room", view: { turn: 3 } });
      }
    },
  );
  expect(stops).toBeGreaterThan(8);
  expect(seen).toEqual(new Set([true, false]));
});
test("a waking that arrives after the Registry gave up does not open the room", async () => {
  const p = await asleep();
  const w = p.world;
  const { deps, reached, deliver } = slowWaking(w);
  const waking = press(w, p.seen, { deps });
  await reached;
  await w.advance(31 * SECOND);
  expect(places(w)).toEqual({ open: [], sleeping: [{ id: p.room, turn: 4 }] });
  deliver();
  expect(await waking).toEqual(stale);
  expect(p.turn).toBe(4);
  expect(wokenCount(p)).toBe(0);
  expect(w.notices).toEqual([]);
});
test("two wakings at once open the room once, and both lead there", async () => {
  const p = await asleep();
  const w = p.world;
  const wakes = p.seen;
  const { deps, reached, deliver } = slowWaking(w);
  const first = press(w, wakes, { deps });
  await reached;
  const open = { ok: true, room: p.room };
  expect(await press(w, wakes)).toEqual(open);
  deliver();
  expect(await first).toEqual(open);
  expect(p.turn).toBe(3);
  expect(wokenCount(p)).toBe(1);
  await p.connect(null, PLAYER_2);
  expect(follow(w.playback(PLAYER_2)).started).toHaveLength(1);
});
test("waking is refused without the speaker, or while every place is taken, and nothing is lost", async () => {
  const p = await asleep();
  const w = p.world;
  const before = structuredClone([w.rooms, places(w)]);
  w.online.delete(speaker);
  expect(await press(w, p.seen)).toEqual({ ok: false, reason: "player-offline" });
  expect([w.rooms, places(w)]).toEqual(before);
  w.online.add(speaker);

  const { registry } = w.registry;
  const full = Array.from({ length: MAX_OPEN_ROOMS }, (_, n) => ({
    id: `other-${n}`,
    code: `other-${n}`,
    ownerId: `other-${n}`,
    playerId: `other-${n}`,
    turn: 1,
  }));
  const rooms = full as unknown as typeof registry.openRooms.rooms;
  w.registry = {
    ...w.registry,
    registry: { ...registry, openRooms: { ...registry.openRooms, rooms } },
  };
  expect(await press(w, p.seen)).toEqual({ ok: false, reason: "service-full" });
  expect(w.rooms).toEqual(before[0]);
  expect(places(w).sleeping).toEqual([{ id: p.room, turn: 2 }]);
});
test("a Wake from before a later waking and sleep changes nothing", async () => {
  const p = await asleep();
  const w = p.world;
  const early = p.seen;
  const { deps, reached, deliver } = slowWaking(w);
  const waking = press(w, early, { deps });
  await reached;
  // Read while the waking is under way, it still is the sleep before it.
  const [read] = await shown(w);
  expect(read).toMatchObject({ isWaiting: true, room: null, sleeping: early });
  deliver();
  await waking;
  await w.advance(3 * DAY);
  expect(p.turn).toBe(4);
  const before = structuredClone(w.rooms);
  expect(await press(w, early)).toEqual(stale);
  expect(w.rooms).toEqual(before);
  expect(places(w)).toEqual({ open: [], sleeping: [{ id: p.room, turn: 4 }] });
});
test("while a room is being woken, an old Start and an Unpair are refused and the waking goes on", async () => {
  const p = await asleep();
  const w = p.world;
  const wakes = p.seen;
  const { deps, reached, deliver } = slowWaking(w);
  const waking = press(w, wakes, { deps });
  await reached;
  expect(await press(w, null)).toEqual(stale);
  expect(await press(w, { id: p.room, turn: 4 })).toEqual(stale);
  for (const room of [null, wakes, { id: p.room, turn: 3 }]) {
    expect(await unpairPlayer(w.deps, owner.id, { pairing: w.pairing(), room })).toEqual(stale);
  }
  expect(w.registry.starting).toHaveLength(1);
  deliver();
  expect(await waking).toEqual({ ok: true, room: p.room });
});
test("a late answer to settling does not touch a room that sleeps again", async () => {
  const p = await asleep();
  const w = p.world;
  await paired(w, second);
  const gate = held();
  const reached = held();
  const { roomSteps } = w.deps;
  const settle: typeof roomSteps.settle = async (open) => {
    const answer = await roomSteps.settle(open);
    reached.release();
    await gate.until;
    return answer;
  };
  const waking = press(w, p.seen, { deps: w.with({ roomSteps: { ...roomSteps, settle } }) });
  await reached.until;
  await w.advance(CLEANUP_RETRY_MS); // published by the saved wake-up
  expect(places(w).open).toEqual([{ id: p.room, turn: 3 }]);
  const other = await press(w, null, { on: second, sleeps: p.seen });
  if (!other.ok) throw new Error(other.reason);
  w.notices.length = 0;
  gate.release();
  expect(await waking).toEqual(stale);
  const open = [{ id: other.room, turn: 1 }];
  expect(places(w)).toEqual({ open, sleeping: [{ id: p.room, turn: 4 }] });
  expect(w.notices).toEqual([]);
});
test("a late sleepPlace does not touch the next waking", async () => {
  const p = await asleep();
  const w = p.world;
  const { deps, reached, deliver } = slowWaking(w);
  const waking = press(w, p.seen, { deps });
  await reached;
  const asked = { id: p.room, turn: 2 };
  expect(await sleepPlace(w.deps, asked)).toBe(true);
  expect(w.registry.starting).toHaveLength(1);
  deliver();
  await waking;
  expect(await sleepPlace(w.deps, asked)).toBe(true);
  expect(places(w)).toEqual({ open: [{ id: p.room, turn: 3 }], sleeping: [] });
});
test("a waking before the answer to sleepPlace plays only on the speaker's new connection", async () => {
  const p = await playing();
  const w = p.world;
  const gate = held();
  const reached = held();
  const { registrySteps } = w.deps;
  const sleepSlowly: typeof registrySteps.sleepPlace = async (room) => {
    const answer = await registrySteps.sleepPlace(room);
    reached.release();
    await gate.until;
    return answer;
  };
  w.now += 3 * DAY;
  w.sent.length = 0;
  const deps = w.with({ registrySteps: { ...registrySteps, sleepPlace: sleepSlowly } });
  const falling = wakeRoom(deps, p.room);
  await reached.until;
  expect(await press(w, p.seen)).toMatchObject({ ok: true });
  await p.connect(null, PLAYER_2);
  gate.release();
  await falling;
  expect(w.record(p.room)).toMatchObject({ turn: 3, holdsPlace: false, player: PLAYER_2 });
  expect(follow(w.playback(PLAYER_2)).started).toEqual([cur(p)]);
  expect(w.playback(PLAYER)).toEqual([]);
  expect(places(w).open).toEqual([{ id: p.room, turn: 3 }]);
});
test("a Start beside no room does not wake one that fell asleep since", async () => {
  const p = await asleep();
  const before = structuredClone(p.world.rooms);
  expect(await press(p.world, null)).toEqual(stale);
  expect(p.world.rooms).toEqual(before);
});
test("starting the other speaker puts the named room to sleep, and back again", async () => {
  const p = await playing();
  const w = p.world;
  await paired(w, second);
  const other = await press(w, null, { on: second, sleeps: p.seen });
  if (!other.ok) throw new Error(other.reason);
  expect(places(w)).toEqual({
    open: [{ id: other.room, turn: 1 }],
    sleeping: [{ id: p.room, turn: 2 }],
  });
  expect(w.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
  expect(await shown(w)).toMatchObject([
    { isWaiting: true, room: null, sleeping: { id: p.room, turn: 2 } },
    { isWaiting: false, room: { id: other.room, turn: 1 }, sleeping: null },
  ]);

  const back = await press(w, p.seen, { sleeps: { id: other.room, turn: 1 } });
  expect(back).toEqual({ ok: true, room: p.room });
  expect(places(w)).toEqual({
    open: [{ id: p.room, turn: 3 }],
    sleeping: [{ id: other.room, turn: 2 }],
  });
  expect(p.waiting).toEqual(["Two", "Three"]);
});
test("waking asks about a room that is open on the other speaker", async () => {
  const p = await asleep();
  const w = p.world;
  await paired(w, second);
  const other = await press(w, null, { on: second });
  if (!other.ok) throw new Error(other.reason);
  expect(await press(w, p.seen)).toEqual({ ok: false, reason: "other-room-open" });
  expect(p.turn).toBe(2);
  expect(await press(w, p.seen, { sleeps: { id: other.room, turn: 1 } })).toMatchObject({
    ok: true,
  });
});
test("the first word of a player let in before the sleep does not replace the one after it", async () => {
  const p = await asleep();
  const w = p.world;
  await press(w, p.seen);
  await p.connect(null, PLAYER_2);
  const late = { ...p.player(connectionId("player-late")), turn: 1 };
  expect(await connectPlayer(w.deps, late, null)).toEqual({ ok: false, reason: "room-ended" });
  expect(w.record(p.room).player).toBe(PLAYER_2);
});
test("joining a room that is being woken counts no wrong code", async () => {
  const p = await asleep();
  const w = p.world;
  const { code } = w.record(p.room).room;
  const { deps, reached, deliver } = slowWaking(w);
  const waking = press(w, p.seen, { deps });
  await reached;
  const join = (profile: typeof ann) =>
    joinRoom(w.deps, { code: typed(code), attemptKey: attemptKey(profile.name), profile });
  expect(await join(ann)).toEqual({ ok: true, room: p.room });
  expect(await join(ben)).toEqual({ ok: false, reason: "room-sleeping" });
  expect(w.registry.registry.wrongRoomCodes.failures).toEqual([]);
  deliver();
  await waking;
  expect(await join(ben)).toEqual({ ok: true, room: p.room });
});
test("a name given while a room is being woken is there when it opens", async () => {
  const p = await asleep();
  const w = p.world;
  const parsed = parsePlayerName("IT");
  if (!parsed.ok) throw new Error(parsed.reason);
  const { deps, reached, deliver } = slowWaking(w);
  const waking = press(w, p.seen, { deps });
  await reached;
  expect(await namePlayer(w.deps, owner.id, w.pairing(), parsed.name)).toEqual({ ok: true });
  deliver();
  await waking;
  expect(w.record(p.room)).toMatchObject({ turn: 3, name: "IT" });
});
test("each speaker of an owner is led to its own room", async () => {
  const p = await asleep();
  const w = p.world;
  await paired(w, second);
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
  const other = await press(w, null, { on: second });
  if (!other.ok) throw new Error(other.reason);
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
  expect(await routePlayer(w.deps, second)).toMatchObject({ room: other.room });
  await press(w, p.seen, { sleeps: { id: other.room, turn: 1 } });
  expect(await routePlayer(w.deps, speaker)).toMatchObject({ room: p.room });
  expect(await routePlayer(w.deps, second)).toBe("wait");
});
test("a player of a room that nobody has noticed asleep waits", async () => {
  const p = await playing();
  const w = p.world;
  w.now += 3 * DAY;
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
  expect(places(w)).toEqual({ open: [], sleeping: [{ id: p.room, turn: 2 }] });
});
test("a woken room stays paused after 3 failures until someone resumes", async () => {
  const p = await party();
  const w = p.world;
  for (const name of ["One", "Two", "Three", "Four"]) await p.add(owner.id, name);
  for (let n = 0; n < FAILURES_BEFORE_PAUSE; n++) {
    await reportFailed(w.deps, p.player(), cur(p), "blocked");
  }
  await w.advance(3 * DAY);
  await press(w, p.seen);
  await p.connect(null, PLAYER_2);
  expect(w.record(p.room).room.playback.pausedBecause).toBe("failures");
  expect(follow(w.playback(PLAYER_2))).toMatchObject({ isPaused: true });
  expect(await resumeRoom(w.deps, p.from(owner.id), p.current?.id ?? null)).toEqual({ ok: true });
});
