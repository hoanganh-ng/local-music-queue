import { beforeEach, expect, test } from "vitest";
import { parseCode } from "../../src/domain/code.ts";
import { entryId, personId, playId, roomId } from "../../src/domain/ids.ts";
import { ROOM_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { Room } from "../../src/domain/room.ts";
import type { Events } from "../../src/domain/room-event.ts";
import { aSong, HOUR, SECOND, T0 } from "./builders.ts";

const owner: Profile = { id: personId("owner"), name: "Owner", picture: null };
const ana: Profile = { id: personId("ana"), name: "Ana", picture: null };
const ben: Profile = { id: personId("ben"), name: "Ben", picture: null };
const cat: Profile = { id: personId("cat"), name: "Cat", picture: null };
const dan: Profile = { id: personId("dan"), name: "Dan", picture: null };

let room: Room;

beforeEach(() => {
  const code = parseCode("ABC234", ROOM_CODE_LENGTH);
  if (code === null) {
    throw new Error("Invalid fixture room code");
  }
  room = Room.open({ id: roomId("room"), code, ownerId: owner.id, now: T0 });
  for (const profile of [owner, ana, ben]) {
    room.arrive(profile, T0);
  }
});

function types(result: Events | { readonly ok: false }): readonly string[] {
  return "events" in result ? result.events.map((event) => event.type) : [];
}

function addOnly(name: string): void {
  room.addSong({ entryId: entryId(name), song: aSong(name), by: ana.id });
}

function start(id: string): void {
  room.startNext(playId(id), T0);
}

function play(name: string): void {
  addOnly(name);
  start(name);
  room.reportStarted(playId(name), T0);
}

test("fails a song that does not start within 60 seconds", () => {
  addOnly("a");
  start("a");
  expect(room.nextWakeAt).toBe(T0 + 60 * SECOND);
  expect(types(room.tick(T0 + 60 * SECOND))).toEqual(["song-failed"]);
});
test("losing the player while starting is not a failure", () => {
  addOnly("a");
  start("a");
  room.playerLost(T0 + SECOND);
  expect(room.tick(T0 + HOUR).events).toEqual([]);
  room.playerReturned(T0 + HOUR);
  expect(room.nextWakeAt).toBe(T0 + HOUR + 60 * SECOND);
});
test("wakes for a running vote", () => {
  play("a");
  room.openVote(ana.id, T0);
  expect(room.nextWakeAt).toBe(T0 + 30 * SECOND);
});
test("a late alarm lets a vote that passed first win over a later start timeout", () => {
  addOnly("a");
  start("a");
  room.arrive(cat, T0);
  room.arrive(dan, T0);
  room.openVote(ana.id, T0 + 20 * SECOND);
  room.castVote(ben.id, "skip", T0 + 20 * SECOND);
  expect(types(room.tick(T0 + 61 * SECOND))).toEqual(["vote-closed", "song-skipped"]);
});
test("a late alarm applies a failed vote and then the start timeout", () => {
  addOnly("a");
  start("a");
  room.openVote(ana.id, T0 + 20 * SECOND);
  expect(types(room.tick(T0 + 61 * SECOND))).toEqual(["vote-closed", "song-failed"]);
});
test("someone arriving before a late alarm does not change a vote that is over", () => {
  play("a");
  room.openVote(ana.id, T0);
  room.arrive(cat, T0 + 31 * SECOND);
  expect(room.toSnapshot().voting.current?.guests).toHaveLength(2);
});
test("rests auto queue after 3 quiet hours and wakes on activity", () => {
  play("a");
  expect(types(room.tick(T0 + 3 * HOUR))).toEqual(["auto-queue-rested"]);
  expect(room.wantsAutoPick).toBe(false);
  expect(types(room.noteActivity(T0 + 4 * HOUR))).toEqual(["auto-queue-woke"]);
  expect(room.wantsAutoPick).toBe(true);
});
test("any activity, such as a search or a refused song, moves both quiet deadlines", () => {
  play("a");
  room.noteActivity(T0 + 2 * HOUR);
  expect(room.tick(T0 + 5 * HOUR - 1).events).toEqual([]);
  expect(types(room.tick(T0 + 5 * HOUR))).toEqual(["auto-queue-rested"]);
  expect(room.tick(T0 + 14 * HOUR - 1).ended).toBeNull();
  expect(room.tick(T0 + 14 * HOUR).ended).toBe("inactive");
});
test("player reports and a page reconnecting by itself are not human activity", () => {
  play("a");
  room.reportPosition(playId("a"), 10, T0 + HOUR);
  room.reportEnded(playId("a"));
  room.arrive(ana, T0 + HOUR);
  expect(room.toSnapshot().lastActivityAt).toBe(T0);
});
test("ends after 12 quiet hours, even with the player connected", () => {
  expect(room.tick(T0 + 12 * HOUR - 1).ended).toBeNull();
  expect(room.tick(T0 + 12 * HOUR).ended).toBe("inactive");
});
test("ends 4 hours after losing the player", () => {
  room.playerLost(T0 + HOUR);
  expect(room.tick(T0 + 5 * HOUR - 1).ended).toBeNull();
  expect(room.tick(T0 + 5 * HOUR).ended).toBe("player-away");
});
test("ticking twice does no harm", () => {
  addOnly("a");
  addOnly("b");
  start("a");
  room.tick(T0 + 60 * SECOND);
  const before = room.toSnapshot();
  expect(room.tick(T0 + 60 * SECOND).events).toEqual([]);
  expect(room.toSnapshot()).toEqual(before);
});
