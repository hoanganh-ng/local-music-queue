import type { PlayView } from "@lmq/core/usecases/room-view.ts";
import { expect, test } from "vitest";
import { elapsedSeconds, timeText } from "../src/progress.ts";
import { song } from "./stand-ins.ts";

/** A song of 200 seconds, at second 50 when measured at time 1 000 000. */
function play(changes: { isStarting?: boolean; durationSeconds?: number | null } = {}): PlayView {
  const { durationSeconds = 200, isStarting = false } = changes;
  const view = song("Song", null);
  return {
    ...view,
    song: { ...view.song, durationSeconds },
    play: "play-1",
    isStarting,
    positionSeconds: 50,
    measuredAt: 1_000_000,
  } as unknown as PlayView;
}

test("progress stands still while starting and while paused", () => {
  expect(elapsedSeconds(play(), false, 1_030_000)).toBe(80);
  expect(elapsedSeconds(play({ isStarting: true }), false, 1_030_000)).toBe(50);
  expect(elapsedSeconds(play(), true, 1_030_000)).toBe(50);
});

test("progress never passes the song's length", () => {
  expect(elapsedSeconds(play(), false, 9_000_000)).toBe(200);
  expect(elapsedSeconds(play({ durationSeconds: 40 }), true, 1_000_000)).toBe(40);
});

test("progress never goes below zero", () => {
  expect(elapsedSeconds(play(), false, 900_000)).toBe(0);
});

test("progress without a known length keeps counting", () => {
  expect(elapsedSeconds(play({ durationSeconds: null }), false, 9_000_000)).toBe(8_050);
});

test.each([
  [0, "0:00"],
  [271.9, "4:31"],
  [3723, "1:02:03"],
])("%s seconds reads %s", (seconds, text) => {
  expect(timeText(seconds)).toBe(text);
});
