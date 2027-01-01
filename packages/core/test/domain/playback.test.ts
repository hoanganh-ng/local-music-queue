import { beforeEach, expect, test } from "vitest";
import { entryId, personId, playId } from "../../src/domain/ids.ts";
import { Playback } from "../../src/domain/playback.ts";
import { aSong, HOUR, MINUTE, roundTrip, SECOND, T0 } from "./builders.ts";

const ana = personId("ana");
let pb: Playback;

beforeEach(() => {
  pb = Playback.empty();
});

function add(name: string): void {
  pb.queue.add({ id: entryId(name), song: aSong(name), addedBy: ana });
}

function play(id: string): void {
  pb.startNext(playId(id), T0);
  pb.confirmStarted(playId(id), T0);
}

function fail(id: string): void {
  pb.startNext(playId(id), T0);
  pb.finish(playId(id), "failed");
}

test("starts one song at a time", () => {
  add("a");
  add("b");
  expect(pb.startNext(playId("1"), T0)?.entry.id).toBe("a");
  expect(pb.startNext(playId("2"), T0)).toBeNull();
  expect(pb.queue.entries).toHaveLength(1);
});
test("a repeated or late end report never uses up another song", () => {
  add("a");
  add("b");
  add("c");
  pb.startNext(playId("1"), T0);
  expect(pb.finish(playId("1"), "ended").ok).toBe(true);
  pb.startNext(playId("2"), T0);
  expect(pb.finish(playId("1"), "ended")).toEqual({ ok: false, reason: "stale-play" });
  expect(pb.current?.id).toBe("2");
  expect(pb.queue.entries).toHaveLength(1);
});
test("pauses itself after 3 failures in a row and keeps waiting songs", () => {
  ["a", "b", "c", "d"].forEach(add);
  fail("1");
  fail("2");
  expect(pb.pausedBecause).toBeNull();
  fail("3");
  expect(pb.pausedBecause).toBe("failures");
  expect(pb.startNext(playId("4"), T0)).toBeNull();
  expect(pb.queue.entries).toHaveLength(1);
});
test("a successful start resets the failure count", () => {
  ["a", "b", "c", "d", "e"].forEach(add);
  fail("1");
  fail("2");
  play("3");
  pb.finish(playId("3"), "ended");
  fail("4");
  fail("5");
  expect(pb.pausedBecause).toBeNull();
});
test("resume resets the failure count and lets the next song start", () => {
  ["a", "b", "c", "d", "e"].forEach(add);
  fail("1");
  fail("2");
  fail("3");
  pb.resume(T0);
  expect(pb.startNext(playId("4"), T0)).not.toBeNull();
  pb.finish(playId("4"), "failed");
  expect(pb.pausedBecause).toBeNull();
});
test("skipping while paused starts nothing until resumed", () => {
  add("a");
  add("b");
  play("1");
  pb.pause(T0);
  pb.finish(playId("1"), "skipped");
  expect(pb.startNext(playId("2"), T0)).toBeNull();
  pb.resume(T0);
  expect(pb.startNext(playId("2"), T0)?.entry.id).toBe("b");
});
test("a skipped or failed song is not picked again", () => {
  add("a");
  add("b");
  play("1");
  pb.finish(playId("1"), "skipped");
  fail("2");
  expect(pb.history.avoids(aSong("a").videoId)).toBe(true);
  expect(pb.history.avoids(aSong("b").videoId)).toBe(true);
  expect(pb.history.takeSeed([])).toBeNull();
});
test("a song that never started does not push a played one out of the last 50", () => {
  for (let i = 0; i < 50; i++) {
    add(`s${i}`);
    play(`${i}`);
    pb.finish(playId(`${i}`), "ended");
  }
  add("bad");
  fail("bad");
  expect(pb.history.avoids(aSong("s0").videoId)).toBe(true);
});
test("refuses to pause or resume twice, changing nothing", () => {
  add("a");
  play("1");
  pb.pause(T0);
  const paused = pb.toSnapshot();
  expect(pb.pause(T0 + SECOND)).toEqual({ ok: false, reason: "already-paused" });
  expect(pb.toSnapshot()).toEqual(paused);
  pb.resume(T0 + MINUTE);
  const resumed = pb.toSnapshot();
  expect(pb.resume(T0 + HOUR)).toEqual({ ok: false, reason: "not-paused" });
  expect(pb.toSnapshot()).toEqual(resumed);
});
test("a repeated start report is refused and changes nothing", () => {
  add("a");
  play("1");
  const before = pb.toSnapshot();
  expect(pb.confirmStarted(playId("1"), T0 + MINUTE)).toEqual({ ok: false, reason: "stale-play" });
  expect(pb.toSnapshot()).toEqual(before);
});
test("pausing stops the current song position until playback resumes", () => {
  add("a");
  play("1");
  expect(pb.pause(T0 + 10 * SECOND).ok).toBe(true);
  expect(pb.current?.positionSeconds(T0 + MINUTE)).toBe(10);

  expect(pb.resume(T0 + MINUTE).ok).toBe(true);
  expect(pb.current?.positionSeconds(T0 + MINUTE + 5 * SECOND)).toBe(15);
});
test("survives being saved and restored mid-song", () => {
  add("a");
  add("b");
  play("1");
  expect(Playback.restore(roundTrip(pb.toSnapshot())).toSnapshot()).toEqual(pb.toSnapshot());
});
