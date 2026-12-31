import { expect, test } from "vitest";
import { elapsedSeconds, timeText } from "../src/progress.ts";
import { play } from "./stand-ins.ts";

/** A song of 200 seconds, at second 50 when measured at time 1 000 000. */
const at50 = (changes: { isStarting?: boolean; durationSeconds?: number | null } = {}) =>
  play({ ...changes, positionSeconds: 50, measuredAt: 1_000_000 });

test("progress stands still while starting and while paused", () => {
  expect(elapsedSeconds(at50(), false, 1_030_000)).toBe(80);
  expect(elapsedSeconds(at50({ isStarting: true }), false, 1_030_000)).toBe(50);
  expect(elapsedSeconds(at50(), true, 1_030_000)).toBe(50);
});

test("progress never passes the song's length", () => {
  expect(elapsedSeconds(at50(), false, 9_000_000)).toBe(200);
  expect(elapsedSeconds(at50({ durationSeconds: 40 }), true, 1_000_000)).toBe(40);
});

test("progress never goes below zero", () => {
  expect(elapsedSeconds(at50(), false, 900_000)).toBe(0);
});

test("progress without a known length keeps counting", () => {
  expect(elapsedSeconds(at50({ durationSeconds: null }), false, 9_000_000)).toBe(8_050);
});

test.each([
  [0, "0:00"],
  [271.9, "4:31"],
  [3723, "1:02:03"],
])("%s seconds reads %s", (seconds, text) => {
  expect(timeText(seconds)).toBe(text);
});
