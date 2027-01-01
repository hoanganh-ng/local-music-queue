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
test("song and playback actions report their activity events", () => {
  const entry = { id: entryId("a"), song: aSong("a"), addedBy: ana.id };
  expect(room.addSong({ entryId: entry.id, song: entry.song, by: ana.id })).toEqual({
    ok: true,
    events: [{ type: "song-added", entry, by: ana.id }],
  });
  addOnly("b");
  expect(room.moveSong(entry.id, 1, owner.id)).toEqual({
    ok: true,
    events: [{ type: "song-moved", entry, by: owner.id }],
  });
  expect(room.removeSong(entry.id, owner.id)).toEqual({
    ok: true,
    events: [{ type: "song-removed", entry, by: owner.id }],
  });
  expect(room.pause(owner.id, T0)).toEqual({
    ok: true,
    events: [{ type: "paused", by: owner.id }],
  });
  expect(room.resume(owner.id, T0)).toEqual({
    ok: true,
    events: [{ type: "resumed", by: owner.id }],
  });
  expect(room.playerLost(T0).events).toEqual([{ type: "player-lost" }]);
  expect(room.playerLost(T0 + 1).events).toEqual([]);
});
test("someone who leaves is no longer here", () => {
  room.leave(ben.id, T0);
  expect(room.toSnapshot().members.members).toMatchObject([
    { id: owner.id, isHere: true },
    { id: ana.id, isHere: true },
    { id: ben.id, isHere: false },
  ]);
});
test("pausing the room holds the song where it was", () => {
  play("a");
  room.pause(owner.id, T0 + 10_000);
  expect(room.toSnapshot().playback.current?.positionSeconds).toBe(10);
});
test("volume changes in the snapshot and survives a restore", () => {
  expect(room.setVolume(42)).toEqual({ ok: true });
  expect(room.toSnapshot().volume).toBe(42);
  reload();
  expect(room.toSnapshot().volume).toBe(42);
});
test("says who skipped a song", () => {
  play("a");
  const r = room.skip(playId("a"), owner.id);
  expect(r.ok && r.events).toMatchObject([{ type: "song-skipped", by: owner.id }]);
  expect(current()).toBeNull();
});
test("a repeated skip never skips the next song", () => {
  addOnly("a");
  addOnly("b");
  start("a");
  room.reportStarted(playId("a"), T0);
  expect(room.skip(playId("a"), owner.id).ok).toBe(true);
  start("b");
  const before = room.toSnapshot();

  expect(room.skip(playId("a"), owner.id)).toEqual({ ok: false, reason: "stale-play" });
  expect(current()?.id).toBe(playId("b"));
  expect(room.toSnapshot()).toEqual(before);
});
test("has nothing to skip or vote on before a song starts", () => {
  addOnly("a");
  expect(room.skip(playId("a"), owner.id)).toEqual({ ok: false, reason: "nothing-playing" });
  expect(room.openVote(playId("a"), ana.id, T0)).toEqual({ ok: false, reason: "nothing-playing" });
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
  room.playerReturned(null, T0);
  expect(room.startNext(playId("1"), T0)).not.toBeNull();
});
test("wants an auto pick only when nothing waits and it has a seed", () => {
  expect(room.wantsAutoPick).toBe(false);
  play("a");
  expect(room.wantsAutoPick).toBe(true);
  addOnly("b");
  expect(room.wantsAutoPick).toBe(false);
});
test("wants no auto pick while the player is away or after three failures", () => {
  play("a");
  expect(room.wantsAutoPick).toBe(true);
  room.playerLost(T0);
  expect(room.wantsAutoPick).toBe(false);
  room.playerReturned(playId("a"), T0);
  room.reportEnded(playId("a"));

  for (const name of ["b", "c", "d"]) {
    addOnly(name);
    start(name);
    room.reportFailed(playId(name), "x");
  }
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
test("a failed pick tries the next seed while any remain", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  expect(ask("x")).toBe(aSong("a").videoId);
  expect(room.toSnapshot().autoQueue.triedSeeds).toEqual([aSong("a").videoId]);
  room.autoPickFailed(entryId("x"));
  expect(room.toSnapshot().autoQueue.askedPick).toBeNull();
  expect(room.wantsAutoPick).toBe(true);
  expect(ask("y")).toBe(aSong("b").videoId);
  expect(room.toSnapshot().autoQueue.triedSeeds).toEqual([aSong("a").videoId, aSong("b").videoId]);
});
test("a failed pick is ignored unless it is the one asked for last", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  ask("x");
  room.autoPickFailed(entryId("other"));
  expect(room.wantsAutoPick).toBe(false);
  expect(room.toSnapshot().autoQueue.askedPick).toBe(entryId("x"));
});
test("a failed pick while auto queue is off is forgotten and its seed is not tried", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  ask("x");
  room.switchAutoQueue(false, owner.id);
  room.autoPickFailed(entryId("x"));
  expect(room.toSnapshot().autoQueue.askedPick).toBeNull();
  expect(room.toSnapshot().autoQueue.triedSeeds ?? []).toEqual([]);
  room.switchAutoQueue(true, owner.id);
  expect(room.wantsAutoPick).toBe(true);
});
test("a failed pick while auto queue is resting is forgotten and its seed is not tried", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  ask("x");
  room.tick(T0 + 3 * HOUR);
  room.autoPickFailed(entryId("x"));
  expect(room.toSnapshot().autoQueue.askedPick).toBeNull();
  expect(room.toSnapshot().autoQueue.triedSeeds ?? []).toEqual([]);
  room.noteActivity(T0 + 3 * HOUR);
  expect(room.wantsAutoPick).toBe(true);
});
test("an accepted pick clears the tried seeds", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  ask("x");
  room.autoPickFailed(entryId("x"));
  expect(pick("y").ok).toBe(true);
  expect(room.toSnapshot().autoQueue.triedSeeds ?? []).toEqual([]);
});
test("a person's song clears the tried seeds", () => {
  play("a");
  room.reportEnded(playId("a"));
  play("b");
  ask("x");
  room.autoPickFailed(entryId("x"));
  ask("y");
  room.autoPickFailed(entryId("y"));
  expect(room.toSnapshot().autoQueue.askedPick).toBeNull();
  expect(room.wantsAutoPick).toBe(false);
  addOnly("c");
  expect(room.toSnapshot().autoQueue.triedSeeds ?? []).toEqual([]);
});
test("a room saved before tried songs were kept treats them as none", () => {
  play("a");
  const snapshot = room.toSnapshot();
  const { triedSeeds: _, ...autoQueue } = snapshot.autoQueue;
  room = Room.restore(roundTrip({ ...snapshot, autoQueue }));
  expect(room.toSnapshot().autoQueue.triedSeeds ?? []).toEqual([]);
  expect(ask("x")).toBe(aSong("a").videoId);
  expect(room.toSnapshot().autoQueue.triedSeeds).toEqual([aSong("a").videoId]);
  room.autoPickFailed(entryId("x"));
  expect(room.toSnapshot().autoQueue.askedPick).toBeNull();
  expect(room.wantsAutoPick).toBe(false);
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
test("resting auto queue drops its waiting pick", () => {
  play("a");
  expect(pick("x").ok).toBe(true);
  expect(waiting().map((entry) => entry.id)).toEqual([entryId("x")]);
  room.tick(T0 + 3 * HOUR);
  expect(waiting()).toEqual([]);
});
test("never picks the song that is now starting", () => {
  play("a");
  room.reportEnded(playId("a"));
  addOnly("b");
  start("b");

  expect(pick("x", "b", "c").ok).toBe(true);
  expect(waiting().map((entry) => entry.song.videoId)).toEqual([aSong("c").videoId]);
});
test("removing your own waiting song leaves it eligible for an auto pick", () => {
  play("a");
  addOnly("b");
  expect(room.removeSong(entryId("b"), ana.id).ok).toBe(true);
  expect(pick("x", "b").ok).toBe(true);
  expect(waiting().map((entry) => entry.song.videoId)).toEqual([aSong("b").videoId]);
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
  room.openVote(playId("a"), ana.id, T0);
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
