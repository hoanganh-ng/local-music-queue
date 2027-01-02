import { expect, test } from "vitest";
import { flowingPath } from "../src/qr-shape.ts";

const SIZE = 29;
const only =
  (...squares: (readonly [x: number, y: number])[]) =>
  (x: number, y: number) =>
    squares.some(([left, top]) => left === x && top === y);
const all = () => true;

const outlines = (path: string) => path.split("Z").filter((each) => each !== "");
const arcs = (outline: string) => outline.split("A").length - 1;

/** The squares that have an outline, each as "x,y". It starts on its square's top edge. */
function drawn(path: string): Set<string> {
  return new Set(
    outlines(path).map((outline) => {
      const [x, y] = outline.slice(1).split(/[ HVA]/);
      return `${Math.floor(Number(x))},${Number(y)}`;
    }),
  );
}

test("a lone square becomes a circle", () => {
  expect(flowingPath(SIZE, only([10, 8]))).toBe(
    "M10.5 8H10.5A0.5 0.5 0 0 1 11 8.5V8.5A0.5 0.5 0 0 1 10.5 9" +
      "H10.5A0.5 0.5 0 0 1 10 8.5V8.5A0.5 0.5 0 0 1 10.5 8Z",
  );
});

test("squares side by side flow together", () => {
  const [left = "", right = ""] = outlines(flowingPath(SIZE, only([10, 8], [11, 8])));
  expect([arcs(left), arcs(right)]).toEqual([2, 2]);
  // Straight to the edge they share, on both sides of it.
  expect(left).toContain("M10.5 8H11V9H10.5");
  expect(right).toContain("M11 8H11.5");
  expect(right.endsWith("H11V8")).toBe(true);
});

test("the corner marks and the middle are left out", () => {
  const path = flowingPath(SIZE, all);
  const squares = drawn(path);
  for (const [x, y] of [
    [0, 0],
    [6, 6],
    [22, 0],
    [28, 6],
    [0, 22],
    [6, 28],
    [14, 14],
  ]) {
    expect(squares).not.toContain(`${x},${y}`);
  }
  for (const [x, y] of [
    [7, 0],
    [0, 7],
    [21, 0],
    [0, 21],
    [28, 28],
    [14, 9],
  ]) {
    expect(squares).toContain(`${x},${y}`);
  }
  // A square beside a mark does not flow into it: only its outer, upper corner is round.
  const beside = outlines(path).find((outline) => outline.startsWith("M7.5 0H")) ?? "";
  expect(arcs(beside)).toBe(1);
});

test.each([29, 33, 37, 41, 45])(
  "the disc hides less than a tenth of the squares, of %i",
  (size) => {
    const marks = 3 * 7 * 7;
    const hidden = size * size - marks - drawn(flowingPath(size, all)).size;
    expect(hidden).toBeGreaterThan(0);
    expect(hidden).toBeLessThan((size * size) / 10);
  },
);
