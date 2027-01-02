import { beforeEach, expect, test } from "vitest";
import { parseCode } from "../../src/domain/code.ts";
import { entryId, personId, playId, roomId } from "../../src/domain/ids.ts";
import { ROOM_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { Room } from "../../src/domain/room.ts";
import type { Song } from "../../src/domain/song.ts";
import { aSong, HOUR, MINUTE, roundTrip, SECOND, T0 } from "./builders.ts";

const DAY = 24 * HOUR;
const owner: Profile = { id: personId("owner"), name: "Owner", picture: null };
const ana: Profile = { id: personId("ana"), name: "Ana", picture: null };
const ben: Profile = { id: personId("ben"), name: "Ben", picture: null };

let room: Room;

beforeEach(() => {
  const code = parseCode("ABC234", ROOM_CODE_LENGTH);
  if (code === null) throw new Error("Invalid fixture room code");
  room = Room.open({ id: roomId("room"), code, ownerId: owner.id, now: T0 });
  for (const profile of [owner, ana, ben]) room.arrive(profile, T0);
});

function add(name: string, changes?: Partial<Song>): void {
  room.addSong({ entryId: entryId(name), song: aSong(name, changes), by: ana.id });
}

function play(name: string, changes?: Partial<Song>): void {
  add(name, changes);
  room.startNext(playId(name), T0);
  room.reportStarted(playId(name), T0);
}

/** Saved and read again in between, as every sleeping room is. */
function sleepAndWake({ from, until }: { from: number; until: number }) {
  room.fallAsleep(from);
  room = Room.restore(roundTrip(room.toSnapshot()));
  return room.wakeUp(owner.id, playId("woken"), until);
}

const current = () => room.toSnapshot().playback.current;

test("the current song goes on after the sleep from where it stopped, as a new play with its full time to start", () => {
  play("a", { durationSeconds: 200 });
  room.playerLost(T0 + 70 * SECOND);
  const until = T0 + 8 * DAY;

  expect(sleepAndWake({ from: T0 + 3 * DAY, until }).events).toEqual([
    { type: "room-woke", by: owner.id },
  ]);

  const woken = {
    id: "woken",
    positionSeconds: 70,
    startDeadline: until + 60_000,
    hasStarted: true,
    isPaused: false,
  };
  expect(current()).toMatchObject(woken);
  room.playerReturned(null, until + 5 * MINUTE);
  expect(current()).toMatchObject({ ...woken, startDeadline: until + 6 * MINUTE });
  expect(room.reportStarted(playId("woken"), until + 5 * MINUTE).events).toEqual([]);
});
test("a room put to sleep while its speaker is there keeps the position of that moment", () => {
  play("a", { durationSeconds: 200 });
  sleepAndWake({ from: T0 + 50 * SECOND, until: T0 + DAY });
  expect(current()).toMatchObject({ positionSeconds: 50 });
});
test("a song that was never heard begins at its beginning", () => {
  add("a");
  room.startNext(playId("a"), T0);
  const until = T0 + DAY;
  sleepAndWake({ from: T0 + 30 * SECOND, until });
  expect(current()).toMatchObject({ id: "woken", positionSeconds: 0, hasStarted: false });
  room.playerReturned(null, until);
  expect(room.reportStarted(playId("woken"), until).events).toMatchObject([
    { type: "song-started" },
  ]);
});
test("waking lifts a person's pause, and the song goes on from where it was paused", () => {
  play("a", { durationSeconds: 200 });
  room.pause(owner.id, T0 + 40 * SECOND);
  sleepAndWake({ from: T0 + HOUR, until: T0 + DAY });
  expect(room.toSnapshot().playback.pausedBecause).toBeNull();
  expect(current()).toMatchObject({ isPaused: false, positionSeconds: 40 });
});
test("waking keeps the pause after failures", () => {
  for (const name of ["a", "b", "c", "d"]) add(name);
  for (const name of ["a", "b", "c"]) {
    room.startNext(playId(name), T0);
    room.reportFailed(playId(name), "it is private");
  }
  sleepAndWake({ from: T0 + HOUR, until: T0 + DAY });
  expect(room.toSnapshot().playback).toMatchObject({ current: null, pausedBecause: "failures" });
  room.playerReturned(null, T0 + DAY);
  expect(room.startNext(playId("d"), T0 + DAY)).toBeNull();
});
test("a running vote ends with the sleep, and the waiting songs keep their order", () => {
  play("a");
  for (const name of ["b", "c", "d"]) add(name);
  room.openVote(playId("a"), ana.id, T0 + SECOND);
  expect(room.toSnapshot().voting.current).not.toBeNull();
  sleepAndWake({ from: T0 + 2 * SECOND, until: T0 + DAY });
  expect(room.toSnapshot().voting.current).toBeNull();
  expect(room.toSnapshot().playback.queue.entries.map(({ id }) => id)).toEqual(["b", "c", "d"]);
  expect(current()?.entry.id).toBe("a");
});
test("auto queue keeps its setting, forgets what it asked for, and no longer rests", () => {
  play("a");
  room.askAutoPick(entryId("pick"));
  room.tick(T0 + 3 * HOUR);
  expect(room.toSnapshot().autoQueue).toMatchObject({ isResting: true, askedPick: "pick" });
  const { events } = sleepAndWake({ from: T0 + 3 * DAY, until: T0 + 4 * DAY });
  expect(events).toHaveLength(1);
  expect(room.toSnapshot().autoQueue).toMatchObject({
    isEnabled: true,
    isResting: false,
    askedPick: null,
  });

  room.switchAutoQueue(false, owner.id);
  sleepAndWake({ from: T0 + 5 * DAY, until: T0 + 6 * DAY });
  expect(room.toSnapshot().autoQueue.isEnabled).toBe(false);
});
test("a room is kept for 30 days after its last activity, also counted from before it slept", () => {
  room.noteActivity(T0 + HOUR);
  room.fallAsleep(T0 + 3 * DAY + HOUR);
  expect(room.keptUntil).toBe(T0 + HOUR + 30 * DAY);
  room.wakeUp(owner.id, playId("woken"), T0 + 20 * DAY);
  expect(room.keptUntil).toBe(T0 + 50 * DAY);
});
test("a room that was woken counts its speaker as away from then on", () => {
  const until = T0 + 20 * DAY;
  sleepAndWake({ from: T0 + 3 * DAY, until });
  expect(room.toSnapshot().playerLostAt).toBe(until);
  expect(room.tick(until + 3 * DAY - 1).isQuiet).toBe(false);
  expect(room.tick(until + 3 * DAY).isQuiet).toBe(true);
});
