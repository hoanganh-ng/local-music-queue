import { expect, test } from "vitest";
import { songColour } from "../src/song-colour.ts";

type Colour = readonly [number, number, number];

/** RGBA pixels of a 48 by 27 picture, filled with the colours in the given shares. */
function picture(...parts: readonly (readonly [Colour, number])[]) {
  const size = 48 * 27;
  const pixels = parts.flatMap(([colour, share]) =>
    Array.from({ length: Math.round(size * share) }, () => [...colour, 255]),
  );
  return new Uint8ClampedArray(pixels.flat());
}

test("finds the hue of a plain picture", () => {
  const red = songColour(picture([[200, 30, 30], 1]));
  const blue = songColour(picture([[30, 60, 200], 1]));
  expect(Math.abs(red.hue - 28)).toBeLessThanOrEqual(2);
  expect(Math.abs(blue.hue - 266)).toBeLessThanOrEqual(2);
  expect([red.strength, blue.strength]).toEqual([0.11, 0.11]);
});

test("a grey, black or white picture gives no strength and never fails", () => {
  for (const level of [0, 128, 255]) {
    const found = songColour(picture([[level, level, level], 1]));
    expect(found.strength).toBeLessThan(0.005);
    expect(Number.isFinite(found.hue)).toBe(true);
  }
});

test("a small bright area wins over a large grey one", () => {
  const found = songColour(picture([[200, 30, 30], 0.2], [[128, 128, 128], 0.8]));
  expect(Math.abs(found.hue - 28)).toBeLessThanOrEqual(2);
});
