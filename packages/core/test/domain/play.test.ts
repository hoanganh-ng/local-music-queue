import { expect, test } from "vitest";
import { type EpochMs, entryId, personId, playId } from "../../src/domain/ids.ts";
import { Play } from "../../src/domain/play.ts";
import type { Song } from "../../src/domain/song.ts";
import { aSong, HOUR, MINUTE, roundTrip, SECOND, T0 } from "./builders.ts";

function request(now: EpochMs, changes?: Partial<Song>): Play {
  return Play.request(
    playId("play"),
    { id: entryId("entry"), song: aSong("song", changes), addedBy: personId("ana") },
    now,
  );
}

function started(now: EpochMs, changes?: Partial<Song>): Play {
  const play = request(now, changes);
  play.confirmStarted(now);
  return play;
}

test("does not advance until sound is confirmed", () => {
  const p = request(T0);
  expect(p.positionSeconds(T0 + 20 * SECOND)).toBe(0);
  p.confirmStarted(T0 + 20 * SECOND);
  expect(p.positionSeconds(T0 + 25 * SECOND)).toBe(5);
});
test("must start within 60 seconds", () => {
  const p = request(T0);
  expect(p.startDeadline).toBe(T0 + 60 * SECOND);
  p.confirmStarted(T0 + SECOND);
  expect(p.startDeadline).toBeNull();
});
test("a repeated start report does not reset the position", () => {
  const p = started(T0);
  p.confirmStarted(T0 + 9 * SECOND);
  expect(p.positionSeconds(T0 + 10 * SECOND)).toBe(10);
});
test("stands still while paused", () => {
  const p = started(T0);
  p.pause(T0 + 5 * SECOND);
  expect(p.positionSeconds(T0 + HOUR)).toBe(5);
  p.resume(T0 + HOUR);
  expect(p.positionSeconds(T0 + HOUR + SECOND)).toBe(6);
});
test("stays paused if sound arrives after a pause", () => {
  const p = request(T0);
  p.pause(T0 + SECOND);
  p.confirmStarted(T0 + 2 * SECOND);
  expect(p.positionSeconds(T0 + MINUTE)).toBe(0);
});
test("pausing while starting keeps the deadline, also after a restore", () => {
  const p = request(T0);
  p.pause(T0 + 10 * SECOND);
  expect(Play.restore(roundTrip(p.toSnapshot())).startDeadline).toBe(T0 + 60 * SECOND);
});
test("never passes the end or goes below zero", () => {
  const p = started(T0, { durationSeconds: 100 });
  expect(p.positionSeconds(T0 + HOUR)).toBe(100);
  expect(p.positionSeconds(T0 - SECOND)).toBe(0);
});
test("keeps counting when the length is unknown", () =>
  expect(started(T0, { durationSeconds: null }).positionSeconds(T0 + HOUR)).toBe(3600));
test("follows the position the player reports", () => {
  const p = started(T0);
  p.correctPosition(42, T0 + MINUTE);
  expect(p.positionSeconds(T0 + MINUTE + SECOND)).toBe(43);
});
test("survives being saved and restored", () => {
  const p = started(T0);
  expect(Play.restore(roundTrip(p.toSnapshot())).positionSeconds(T0 + SECOND)).toBe(1);
});
