import { beforeEach, expect, test } from "vitest";
import { parseCode } from "../../src/domain/code.ts";
import { entryId, personId, playId, roomId } from "../../src/domain/ids.ts";
import { ROOM_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { Play } from "../../src/domain/play.ts";
import { Room } from "../../src/domain/room.ts";
import type { Events } from "../../src/domain/room-event.ts";
import { sleepsWithoutSpeakerAt } from "../../src/domain/room-schedule.ts";
import { aSong, HOUR, MINUTE, roundTrip, SECOND, T0 } from "./builders.ts";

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

function currentPlay(inRoom = room): Play {
  const snapshot = inRoom.toSnapshot().playback.current;
  if (snapshot === null) throw new Error("Expected a current play");
  return Play.restore(snapshot);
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
  room.playerReturned(playId("a"), T0 + HOUR);
  expect(room.nextWakeAt).toBe(T0 + HOUR + 60 * SECOND);
});
test("a replay resumes at the position when the player was lost", () => {
  play("a");
  room.playerLost(T0 + MINUTE);
  const returnedAt = T0 + 5 * MINUTE;
  expect(room.playerReturned(null, returnedAt).events).toEqual([{ type: "player-returned" }]);
  expect(currentPlay().positionSeconds(returnedAt)).toBe(60);
  expect(currentPlay().positionSeconds(returnedAt + 10 * SECOND)).toBe(60);
  expect(currentPlay().startDeadline).toBe(returnedAt + MINUTE);

  const confirmedAt = returnedAt + 10 * SECOND;
  room.reportStarted(playId("a"), confirmedAt);
  expect(currentPlay().positionSeconds(confirmedAt + 10 * SECOND)).toBe(70);
});
test("a replay nobody answers fails after 60 seconds", () => {
  play("a");
  room.playerLost(T0 + MINUTE);
  const returnedAt = T0 + 5 * MINUTE;
  room.playerReturned(null, returnedAt);
  const entry = currentPlay().entry;

  expect(room.tick(returnedAt + MINUTE - 1).events).toEqual([]);
  expect(room.tick(returnedAt + MINUTE).events).toEqual([
    {
      type: "song-failed",
      entry,
      why: "no answer from the player",
    },
  ]);
  expect(room.toSnapshot().playback.current).toBeNull();
});
test("a replayed song is remembered and announced once", () => {
  addOnly("a");
  start("a");
  expect(room.reportStarted(playId("a"), T0).events).toEqual([
    { type: "song-started", entry: currentPlay().entry },
  ]);
  const history = room.toSnapshot().playback.history;
  room.playerLost(T0 + MINUTE);
  const returnedAt = T0 + 5 * MINUTE;
  room.playerReturned(null, returnedAt);
  expect(currentPlay().startDeadline).toBe(returnedAt + MINUTE);

  expect(room.reportStarted(playId("a"), returnedAt + SECOND).events).toEqual([]);
  expect(currentPlay().startDeadline).toBeNull();
  expect(room.toSnapshot().playback.history).toEqual(history);
});
test("a song that kept playing retains its position and has no new deadline", () => {
  play("a");
  room.playerLost(T0 + MINUTE);
  const returnedAt = T0 + 90 * SECOND;
  expect(room.playerReturned(playId("a"), returnedAt).events).toEqual([
    { type: "player-returned" },
  ]);

  expect(currentPlay().positionSeconds(returnedAt)).toBe(90);
  expect(currentPlay().startDeadline).toBeNull();
});
test("asks for a replay even when the room did not notice the loss", () => {
  play("a");
  const returnedAt = T0 + 30 * SECOND;
  expect(room.playerReturned(null, returnedAt).events).toEqual([]);

  expect(currentPlay().startDeadline).toBe(returnedAt + MINUTE);
  expect(currentPlay().positionSeconds(returnedAt + SECOND)).toBe(30);
});
test("a paused song stays paused when the player returns without it", () => {
  play("a");
  room.playerLost(T0 + MINUTE);
  expect(room.pause(owner.id, T0 + 70 * SECOND).ok).toBe(true);
  const returnedAt = T0 + 5 * MINUTE;
  room.playerReturned(null, returnedAt);
  expect(currentPlay().startDeadline).toBe(returnedAt + MINUTE);
  room.reportStarted(playId("a"), returnedAt + SECOND);

  expect(currentPlay().isPaused).toBe(true);
  expect(currentPlay().positionSeconds(returnedAt + 20 * SECOND)).toBe(60);
});
test("the room can be saved and restored during a replay", () => {
  play("a");
  room.playerLost(T0 + MINUTE);
  const returnedAt = T0 + 5 * MINUTE;
  room.playerReturned(null, returnedAt);

  const snapshot = room.toSnapshot();
  const restored = Room.restore(roundTrip(snapshot));
  expect(restored.toSnapshot()).toEqual(snapshot);
  expect(restored.toSnapshot().playback.current?.hasStarted).toBe(true);
  expect(currentPlay(restored).startDeadline).toBe(returnedAt + MINUTE);
  expect(currentPlay(restored).positionSeconds(returnedAt + SECOND)).toBe(60);
  expect(restored.reportStarted(playId("a"), returnedAt + SECOND).events).toEqual([]);
  expect(currentPlay(restored).positionSeconds(returnedAt + 11 * SECOND)).toBe(70);
});
test("wakes for a running vote", () => {
  play("a");
  room.openVote(playId("a"), ana.id, T0);
  expect(room.nextWakeAt).toBe(T0 + 30 * SECOND);
});
test("a late alarm lets a vote that passed first win over a later start timeout", () => {
  addOnly("a");
  start("a");
  room.arrive(cat, T0);
  room.arrive(dan, T0);
  room.openVote(playId("a"), ana.id, T0 + 20 * SECOND);
  room.castVote(playId("a"), ben.id, "skip", T0 + 20 * SECOND);
  expect(types(room.tick(T0 + 61 * SECOND))).toEqual(["vote-closed", "song-skipped"]);
});
test("a late alarm applies a failed vote and then the start timeout", () => {
  addOnly("a");
  start("a");
  room.openVote(playId("a"), ana.id, T0 + 20 * SECOND);
  expect(types(room.tick(T0 + 61 * SECOND))).toEqual(["vote-closed", "song-failed"]);
});
test("someone arriving before a late alarm does not change a vote that is over", () => {
  play("a");
  room.openVote(playId("a"), ana.id, T0);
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
  expect(room.tick(T0 + 74 * HOUR - 1).isQuiet).toBe(false);
  expect(room.tick(T0 + 74 * HOUR).isQuiet).toBe(true);
});
test("player reports and a page reconnecting by itself are not human activity", () => {
  play("a");
  room.reportPosition(playId("a"), 10, T0 + HOUR);
  room.reportEnded(playId("a"));
  room.arrive(ana, T0 + HOUR);
  expect(room.toSnapshot().lastActivityAt).toBe(T0);
});
test("corrects the current position and ignores a report about an earlier play", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  const now = T0 + MINUTE;
  room.reportPosition(playId("b"), 24, now);
  expect(currentPlay().positionSeconds(now)).toBe(24);

  const before = room.toSnapshot();
  room.reportPosition(playId("a"), 12, now + SECOND);
  expect(room.toSnapshot()).toEqual(before);
});
test("wants to sleep after 3 quiet days, even with the player connected", () => {
  expect(room.tick(T0 + 72 * HOUR - 1).isQuiet).toBe(false);
  expect(room.tick(T0 + 72 * HOUR).isQuiet).toBe(true);
});
test("wants to sleep 3 days after losing the player, although people still come by", () => {
  room.playerLost(T0 + HOUR);
  room.noteActivity(T0 + 50 * HOUR);
  expect(room.tick(T0 + 73 * HOUR - 1).isQuiet).toBe(false);
  expect(room.tick(T0 + 73 * HOUR).isQuiet).toBe(true);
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

test("tells no time while the speaker is there", () => {
  expect(sleepsWithoutSpeakerAt({ lastActivityAt: T0, playerLostAt: null })).toBeNull();
});

test("sleeps 3 days after the speaker was lost", () => {
  const lost = { lastActivityAt: T0 + 50 * HOUR, playerLostAt: T0 + HOUR };
  expect(sleepsWithoutSpeakerAt(lost)).toBe(T0 + 73 * HOUR);
});

test("sleeps earlier when nobody did anything for 3 days", () => {
  const quiet = { lastActivityAt: T0, playerLostAt: T0 + 10 * HOUR };
  expect(sleepsWithoutSpeakerAt(quiet)).toBe(T0 + 72 * HOUR);
});

test("counts again from a new loss", () => {
  room.playerLost(T0 + HOUR);
  room.playerReturned(null, T0 + 2 * HOUR);
  expect(sleepsWithoutSpeakerAt(room.toSnapshot())).toBeNull();
  room.playerLost(T0 + 3 * HOUR);
  room.noteActivity(T0 + 4 * HOUR);
  expect(sleepsWithoutSpeakerAt(room.toSnapshot())).toBe(T0 + 75 * HOUR);
});
