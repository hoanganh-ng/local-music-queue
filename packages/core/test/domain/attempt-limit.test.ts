import { beforeEach, expect, test } from "vitest";
import { AttemptLimit } from "../../src/domain/attempt-limit.ts";
import { attemptKey } from "../../src/domain/ids.ts";
import { HOUR, MINUTE, roundTrip, T0 } from "./builders.ts";

const keyA = attemptKey("key-a");
const keyB = attemptKey("key-b");
let limit: AttemptLimit;

beforeEach(() => {
  limit = AttemptLimit.empty(5);
});

test("blocks one key after too many failures, for 10 minutes", () => {
  for (let i = 0; i < 5; i++) limit.recordFailure(keyA, T0);
  expect(limit.isBlocked(keyA, T0)).toBe(true);
  expect(limit.isBlocked(keyB, T0)).toBe(false);
  expect(limit.isBlocked(keyA, T0 + 10 * MINUTE)).toBe(false);
});
test("forgets old failures", () => {
  limit.recordFailure(keyA, T0);
  limit.recordFailure(keyB, T0 + HOUR);
  expect(limit.toSnapshot().failures).toHaveLength(1);
});
test("still blocks after being saved and restored", () => {
  for (let i = 0; i < 5; i++) limit.recordFailure(keyA, T0);
  expect(AttemptLimit.restore(5, roundTrip(limit.toSnapshot())).isBlocked(keyA, T0)).toBe(true);
});
