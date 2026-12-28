import { beforeEach, expect, test } from "vitest";
import { parseCode } from "../../src/domain/code.ts";
import { entryId, personId, playId, roomId } from "../../src/domain/ids.ts";
import { ROOM_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { Room } from "../../src/domain/room.ts";
import type { Events } from "../../src/domain/room-event.ts";
import { aSong, HOUR, roundTrip, T0 } from "./builders.ts";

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

function ask(id: string) {
  return room.askAutoPick(entryId(id));
}

function offer(id: string, ...names: string[]) {
  const candidates = (names.length === 0 ? [id] : names).map((name) => ({
    ...aSong(name),
    isLive: false,
  }));
  return room.offerAutoPick(entryId(id), candidates);
}

function pick(id: string, ...names: string[]) {
  ask(id);
  return offer(id, ...names);
}

function waiting() {
  return room.toSnapshot().playback.queue.entries;
}

function reload(): void {
  room = Room.restore(roundTrip(room.toSnapshot()));
}

test("logs a person joining only the first time", () => {
  expect(types(room.arrive(cat, T0))).toEqual(["joined"]);
  room.leave(cat.id, T0);
  expect(types(room.arrive(cat, T0))).toEqual([]);
});
test("says who skipped a song", () => {
  play("a");
  const r = room.skip(owner.id);
  expect(r.ok && r.events).toMatchObject([{ type: "song-skipped", by: owner.id }]);
  expect(current()).toBeNull();
});
test("has nothing to skip or vote on before a song starts", () => {
  addOnly("a");
  expect(room.skip(owner.id)).toEqual({ ok: false, reason: "nothing-playing" });
  expect(room.openVote(ana.id, T0)).toEqual({ ok: false, reason: "nothing-playing" });
});
test("a late report about an earlier play changes nothing", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  const before = room.toSnapshot();
  expect(room.reportEnded(playId("a")).events).toEqual([]);
  expect(room.reportFailed(playId("a"), "x").events).toEqual([]);
  expect(room.toSnapshot()).toEqual(before);
});
test("tells everyone when it pauses after failures", () => {
  ["a", "b", "c"].forEach(addOnly);
  start("1");
  room.reportFailed(playId("1"), "x");
  start("2");
  room.reportFailed(playId("2"), "x");
  start("3");
  expect(types(room.reportFailed(playId("3"), "x"))).toEqual([
    "song-failed",
    "paused-after-failures",
  ]);
  addOnly("d");
  expect(room.startNext(playId("4"), T0)).toBeNull();
  room.resume(owner.id, T0);
  expect(room.startNext(playId("4"), T0)?.entry.id).toBe("d");
});
test("starts nothing while the player is away", () => {
  addOnly("a");
  room.playerLost(T0);
  expect(room.startNext(playId("1"), T0)).toBeNull();
  room.playerReturned(T0);
  expect(room.startNext(playId("1"), T0)).not.toBeNull();
});
test("wants an auto pick only when nothing waits and it has a seed", () => {
  expect(room.wantsAutoPick).toBe(false);
  play("a");
  expect(room.wantsAutoPick).toBe(true);
  addOnly("b");
  expect(room.wantsAutoPick).toBe(false);
});
test("discards a pick asked for before a person added a song, even once that song plays", () => {
  play("a");
  ask("x");
  addOnly("b");
  expect(offer("x")).toEqual({ ok: false, reason: "not-needed" });
  reload();
  room.reportEnded(playId("a"));
  start("b");
  expect(room.wantsAutoPick).toBe(true);
  expect(offer("x")).toEqual({ ok: false, reason: "not-needed" });
  ask("y");
  expect(offer("x").ok).toBe(false);
  expect(offer("y").ok).toBe(true);
});
test("asks for one pick at a time", () => {
  play("a");
  expect(ask("x")).toBe(aSong("a").videoId);
  expect(room.wantsAutoPick).toBe(false);
  expect(ask("y")).toBeNull();
});
test("after a failed pick stays quiet until someone adds a song", () => {
  play("a");
  expect(pick("x", "a")).toEqual({ ok: false, reason: "nothing-suitable" });
  reload();
  room.noteActivity(T0);
  room.switchAutoQueue(false, owner.id);
  room.switchAutoQueue(true, owner.id);
  room.reportEnded(playId("a"));
  expect(room.wantsAutoPick).toBe(false);
  play("b");
  expect(room.wantsAutoPick).toBe(true);
});
test.each([
  [
    "is switched off",
    () => room.switchAutoQueue(false, owner.id),
    () => room.switchAutoQueue(true, owner.id),
  ],
  ["rests", () => room.tick(T0 + 3 * HOUR), () => room.noteActivity(T0 + 3 * HOUR)],
] as const)(
  "refuses a pick that arrives after auto queue %s, then stays quiet until someone adds a song",
  (_, stop, restart) => {
    play("a");
    ask("x");
    stop();
    const before = room.toSnapshot();
    expect(offer("x")).toEqual({ ok: false, reason: "not-needed" });
    expect(room.toSnapshot()).toEqual(before);
    expect(waiting()).toEqual([]);
    reload();
    restart();
    room.reportEnded(playId("a"));
    expect(room.wantsAutoPick).toBe(false);
    play("b");
    expect(room.wantsAutoPick).toBe(true);
  },
);
test("switching auto queue off drops its waiting pick", () => {
  play("a");
  pick("x");
  room.switchAutoQueue(false, owner.id);
  expect(waiting()).toEqual([]);
  expect(room.wantsAutoPick).toBe(false);
  expect(room.switchAutoQueue(false, owner.id).events).toEqual([]);
});
test("does not offer a removed auto pick again", () => {
  play("a");
  pick("x");
  room.removeSong(entryId("x"), owner.id);
  expect(pick("y", "x")).toEqual({ ok: false, reason: "nothing-suitable" });
});
test.each([-1, 101, 50.5])("refuses volume %d", (n) =>
  expect(room.setVolume(n)).toEqual({ ok: false, reason: "out-of-range" }),
);
test("a refused action changes nothing", () => {
  play("a");
  const before = room.toSnapshot();
  expect(room.moveSong(entryId("a"), 0, owner.id).ok).toBe(false);
  expect(room.toSnapshot()).toEqual(before);
});
test("survives being saved and restored mid-song", () => {
  play("a");
  addOnly("b");
  room.openVote(ana.id, T0);
  expect(Room.restore(roundTrip(room.toSnapshot())).toSnapshot()).toEqual(room.toSnapshot());
});
test("a full party's room stays small enough to load for every event", () => {
  for (let g = 0; g < 20; g++) {
    const by = personId(`guest-${g}`);
    room.arrive({ id: by, name: "n".repeat(30), picture: "p".repeat(100) }, T0);
    for (let i = 0; i < 5; i++)
      room.addSong({
        entryId: entryId(`entry-${g}-${i}`.padEnd(36)),
        song: aSong(`song-${g}-${i}`, { title: "t".repeat(100), channel: "c".repeat(30) }),
        by,
      });
  }
  expect(waiting()).toHaveLength(100);
  expect(JSON.stringify(room.toSnapshot()).length).toBeLessThan(50_000);
});
