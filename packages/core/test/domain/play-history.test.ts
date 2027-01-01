import { beforeEach, expect, test } from "vitest";
import { entryId, type PersonId, personId } from "../../src/domain/ids.ts";
import { chooseAutoPick, PlayHistory } from "../../src/domain/play-history.ts";
import type { QueueEntry } from "../../src/domain/queue.ts";
import { aSong, roundTrip } from "./builders.ts";

const ana = personId("ana");
const ben = personId("ben");
let h: PlayHistory;

beforeEach(() => {
  h = PlayHistory.empty();
});

function entry(name: string, addedBy: PersonId | "auto"): QueueEntry {
  return { id: entryId(name), song: aSong(name), addedBy };
}

test("avoids the last 50 songs played, then forgets the oldest", () => {
  for (let i = 0; i < 51; i++) h.recordStarted(entry(`s${i}`, ana));
  expect(h.avoids(aSong("s0").videoId)).toBe(false);
  expect(h.avoids(aSong("s1").videoId)).toBe(true);
});
test("never picks a skipped song again, however long ago", () => {
  h.recordRejected(aSong("a").videoId);
  for (let i = 0; i < 60; i++) h.recordStarted(entry(`s${i}`, ana));
  expect(h.avoids(aSong("a").videoId)).toBe(true);
});
test("rotates seeds among people's songs", () => {
  h.recordStarted(entry("a", ana));
  h.recordStarted(entry("b", ben));
  expect([h.takeSeed([]), h.takeSeed([]), h.takeSeed([])]).toEqual([
    aSong("a").videoId,
    aSong("b").videoId,
    aSong("a").videoId,
  ]);
});
test("skips seeds already tried, and gives none when every seed was tried", () => {
  h.recordStarted(entry("a", ana));
  h.recordStarted(entry("b", ben));
  expect(h.takeSeed([aSong("a").videoId])).toBe(aSong("b").videoId);
  expect(h.takeSeed([aSong("a").videoId, aSong("b").videoId])).toBeNull();
});
test("rejecting a seed before the next one preserves the rotation", () => {
  for (const name of ["a", "b", "c"]) h.recordStarted(entry(name, ana));
  h.takeSeed([]);
  h.takeSeed([]);

  h.recordRejected(aSong("a").videoId);
  expect(h.takeSeed([])).toBe(aSong("c").videoId);
});
test("rejecting the last seed when it is next returns to the first", () => {
  h.recordStarted(entry("a", ana));
  h.recordStarted(entry("b", ana));
  h.takeSeed([]);
  h.recordRejected(aSong("b").videoId);
  expect(h.takeSeed([])).toBe(aSong("a").videoId);
});
test("a song played twice is a seed once", () => {
  h.recordStarted(entry("a", ana));
  h.recordStarted(entry("a", ben));
  expect(h.toSnapshot().seeds).toEqual([aSong("a").videoId]);
});
test("a rejected song played again does not become a seed", () => {
  h.recordStarted(entry("a", ana));
  h.recordRejected(aSong("a").videoId);
  h.recordStarted(entry("a", ben));
  expect(h.toSnapshot().seeds).toEqual([]);
});
test("keeps the latest 5 seeds, and its place among them after a restore", () => {
  for (const n of ["a", "b", "c", "d", "e", "f"]) h.recordStarted(entry(n, ana));
  expect(h.takeSeed([])).toBe(aSong("b").videoId);
  h = PlayHistory.restore(roundTrip(h.toSnapshot()));
  expect(h.takeSeed([])).toBe(aSong("c").videoId);
});
test("auto picks and skipped songs are not seeds", () => {
  h.recordStarted(entry("x", "auto"));
  h.recordStarted(entry("a", ana));
  h.recordRejected(aSong("a").videoId);
  expect(h.hasSeed).toBe(false);
  expect(h.takeSeed([])).toBeNull();
});
test("picks the first suitable song", () => {
  h.recordStarted(entry("played", ana));
  const found = (name: string, changes = {}) => ({ ...aSong(name), isLive: false, ...changes });
  expect(
    chooseAutoPick(
      [
        found("played"),
        found("now"),
        found("live", { isLive: true }),
        found("long", { durationSeconds: 601 }),
        found("unknown", { durationSeconds: null }),
        found("ok", { durationSeconds: 600 }),
      ],
      h,
      aSong("now").videoId,
    )?.title,
  ).toBe("ok");
  expect(chooseAutoPick([found("played")], h, null)).toBeNull();
});
