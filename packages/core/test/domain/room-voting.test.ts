import { beforeEach, expect, test } from "vitest";
import { parseCode } from "../../src/domain/code.ts";
import { entryId, personId, playId, roomId } from "../../src/domain/ids.ts";
import { ROOM_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { Room } from "../../src/domain/room.ts";
import type { Events } from "../../src/domain/room-event.ts";
import { aSong, MINUTE, SECOND, T0 } from "./builders.ts";

const owner: Profile = { id: personId("owner"), name: "Owner", picture: null };
const ana: Profile = { id: personId("ana"), name: "Ana", picture: null };
const ben: Profile = { id: personId("ben"), name: "Ben", picture: null };
const cat: Profile = { id: personId("cat"), name: "Cat", picture: null };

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

function current() {
  return room.toSnapshot().playback.current;
}

test("skips at once when more than half of guests agree", () => {
  play("a");
  room.openVote(playId("a"), ana.id, T0);
  const r = room.castVote(playId("a"), ben.id, "skip", T0);
  expect(types(r)).toEqual(["vote-closed", "song-skipped"]);
  expect(current()).toBeNull();
});
test("a late request to vote on an earlier song opens no vote on the next one", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  const before = room.toSnapshot();

  expect(room.openVote(playId("a"), ana.id, T0)).toEqual({ ok: false, reason: "stale-play" });
  expect(room.toSnapshot()).toEqual(before);
});
test("a late vote about an earlier song does not count against the next one", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  expect(room.openVote(playId("b"), ana.id, T0).ok).toBe(true);
  const before = room.toSnapshot();

  expect(room.castVote(playId("a"), ben.id, "skip", T0)).toEqual({
    ok: false,
    reason: "stale-play",
  });
  expect(room.toSnapshot()).toEqual(before);
});
test.each([
  ["ends", () => room.reportEnded(playId("a"))],
  ["fails", () => room.reportFailed(playId("a"), "x")],
  ["is skipped by the owner", () => room.skip(playId("a"), owner.id)],
] as const)("when a song %s, its vote never touches the next one", (_, finish) => {
  play("a");
  addOnly("b");
  room.openVote(playId("a"), ana.id, T0);
  finish();
  start("b");
  expect(room.castVote(playId("a"), ben.id, "skip", T0)).toEqual({ ok: false, reason: "no-vote" });
  expect(room.tick(T0 + MINUTE - 1).events).toEqual([]);
  expect(current()?.id).toBe("b");
});
test("a song that is still starting can be voted on", () => {
  addOnly("a");
  start("a");
  expect(room.openVote(playId("a"), ana.id, T0).ok).toBe(true);
});
test("a guest arriving mid-vote is counted; the owner is not", () => {
  play("a");
  room.openVote(playId("a"), ana.id, T0);
  room.arrive(cat, T0);
  room.arrive(owner, T0);
  expect(room.toSnapshot().voting.current?.guests).toHaveLength(3);
});
test("reports totals without saying who voted which way", () => {
  play("a");
  room.openVote(playId("a"), ana.id, T0);
  const { events } = room.tick(T0 + 30 * SECOND);
  expect(events).toEqual([{ type: "vote-closed", result: "keep", totals: { skip: 1, keep: 0 } }]);
});
