import { beforeEach, expect, test } from "vitest";
import { entryId, type PersonId, personId } from "../../src/domain/ids.ts";
import { Queue } from "../../src/domain/queue.ts";
import { aSong, roundTrip } from "./builders.ts";

const ana = personId("ana");
const ben = personId("ben");
let q: Queue;

beforeEach(() => {
  q = Queue.empty();
});

function titles(queue: Queue): string[] {
  return queue.entries.map((entry) => entry.song.title);
}

function add(queue: Queue, name: string, addedBy: PersonId) {
  return queue.add({ id: entryId(name), song: aSong(name), addedBy });
}

test("plays songs in the order added", () => {
  add(q, "a", ana);
  add(q, "b", ben);
  expect(q.takeNext()?.id).toBe("a");
  expect(q.takeNext()?.id).toBe("b");
  expect(q.takeNext()).toBeNull();
});
test("refuses a sixth waiting song from the same person", () => {
  for (const n of ["1", "2", "3", "4", "5"]) add(q, n, ana);
  expect(add(q, "6", ana)).toEqual({ ok: false, reason: "limit-reached" });
  expect(q.entries).toHaveLength(5);
  expect(add(q, "7", ben).ok).toBe(true);
});
test("opens a slot when a song starts", () => {
  for (const n of ["1", "2", "3", "4", "5"]) add(q, n, ana);
  q.takeNext();
  expect(add(q, "6", ana).ok).toBe(true);
});
test("refuses a song that is already waiting", () => {
  add(q, "a", ana);
  expect(q.add({ id: entryId("other"), song: aSong("a"), addedBy: ben })).toEqual({
    ok: false,
    reason: "already-waiting",
  });
});
test("an auto pick gives way to a person's song, even the same one", () => {
  q.offerAutoPick(entryId("x"), aSong("a"));
  expect(add(q, "a", ana).ok).toBe(true);
  expect(q.autoPick).toBeNull();
  expect(titles(q)).toEqual(["a"]);
});
test("checks the limit before the duplicate", () => {
  for (const n of ["1", "2", "3", "4", "5"]) add(q, n, ana);
  expect(q.add({ id: entryId("again"), song: aSong("1"), addedBy: ana })).toEqual({
    ok: false,
    reason: "limit-reached",
  });
});
test("a refused song changes nothing", () => {
  for (const n of ["1", "2", "3", "4", "5"]) add(q, n, ana);
  const before = q.toSnapshot();
  add(q, "6", ana);
  expect(q.toSnapshot()).toEqual(before);
});
test("takes no auto pick while a person's song or another pick waits", () => {
  add(q, "a", ana);
  expect(q.offerAutoPick(entryId("x"), aSong("x"))).toEqual({ ok: false, reason: "not-needed" });
  q.takeNext();
  expect(q.offerAutoPick(entryId("x"), aSong("x")).ok).toBe(true);
  expect(q.offerAutoPick(entryId("y"), aSong("y")).ok).toBe(false);
});
test("moves a song, treating a position past the end as last", () => {
  add(q, "a", ana);
  add(q, "b", ana);
  add(q, "c", ana);
  q.move(entryId("a"), 99);
  expect(titles(q)).toEqual(["b", "c", "a"]);
  q.move(entryId("a"), -1);
  expect(titles(q)).toEqual(["a", "b", "c"]);
});
test("does not move an auto pick", () => {
  q.offerAutoPick(entryId("x"), aSong("x"));
  expect(q.move(entryId("x"), 0)).toEqual({ ok: false, reason: "auto-pick" });
});
test("a song that just started can no longer be removed or moved", () => {
  add(q, "a", ana);
  add(q, "b", ben);
  q.takeNext();
  expect(q.remove(entryId("a"))).toEqual({ ok: false, reason: "not-waiting" });
  expect(q.move(entryId("a"), 1)).toEqual({ ok: false, reason: "not-waiting" });
  expect(titles(q)).toEqual(["b"]);
});
test("survives being saved and restored", () => {
  add(q, "a", ana);
  expect(Queue.restore(roundTrip(q.toSnapshot())).toSnapshot()).toEqual(q.toSnapshot());
});
