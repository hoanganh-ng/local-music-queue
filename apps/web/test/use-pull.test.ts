import { expect, test } from "vitest";
import { endsOpen, pullKind, speedOf } from "../src/use-pull.ts";

// Places are pixels from fully open, to the right: 0 is open, the width is closed.
const width = 300;

test("a pull past a third or a quick one opens, a short slow one does not", () => {
  const fromClosed = (at: number, speed = 0) => endsOpen({ wasOpen: false, at, width, speed });
  expect([fromClosed(199), fromClosed(200), fromClosed(280)]).toEqual([true, false, false]);
  // Quick to the left opens it from anywhere, and quick to the right takes it back.
  expect([fromClosed(280, -0.6), fromClosed(100, 0.6), fromClosed(280, -0.4)]).toEqual([
    true,
    false,
    false,
  ]);

  // Closing goes by the same measure.
  const fromOpen = (at: number, speed = 0) => endsOpen({ wasOpen: true, at, width, speed });
  expect([fromOpen(100), fromOpen(101), fromOpen(20, 0.6), fromOpen(200, -0.6)]).toEqual([
    true,
    false,
    false,
    true,
  ]);
});

test("a move that is more down than sideways is a scroll", () => {
  expect([pullKind(-20, 21), pullKind(20, -21), pullKind(0, 40)]).toEqual([
    "scroll",
    "scroll",
    "scroll",
  ]);
  expect([pullKind(-21, 20), pullKind(21, -20)]).toEqual(["pull", "pull"]);
  // A tap that trembles is neither.
  expect([pullKind(0, 0), pullKind(-7, 5), pullKind(3, 9)]).toEqual(["still", "still", "still"]);
});

test("the speed is that of the last moment, not of the whole way", () => {
  const way = [
    { x: 300, time: 0 },
    { x: 200, time: 100 },
  ];
  expect(speedOf(way, { x: 150, time: 150 })).toBe(-1);
  // Held still before letting go.
  expect(speedOf(way, { x: 200, time: 900 })).toBe(0);
});

test("a flick after holding still is quick", () => {
  const held = [{ x: 377, time: 0 }];
  // One sample, after 200 ms at rest, and let go at once.
  const way = [...held, { x: 300, time: 200 }];
  expect(speedOf(way, { x: 300, time: 201 })).toBeLessThan(-0.5);
});

test("a pull that stood still before letting go is not quick", () => {
  const way = [
    { x: 377, time: 0 },
    { x: 300, time: 16 },
  ];
  expect(speedOf(way, { x: 300, time: 137 })).toBe(0);
  expect(speedOf(way, { x: 300, time: 900 })).toBe(0);
});
