import { expect, test } from "vitest";
import { dayAndTime, timeOfDay } from "../src/time-of-day.ts";

const at = (day: number, hour: number) => new Date(2027, 0, day, hour).getTime();

test("names the day only when it is not today", () => {
  const end = at(5, 18); // a Tuesday
  expect(dayAndTime(end, at(5, 0))).toBe(`at ${timeOfDay(end)}`);
  expect(dayAndTime(end, at(4, 23))).toBe(`on Tuesday at ${timeOfDay(end)}`);
});
