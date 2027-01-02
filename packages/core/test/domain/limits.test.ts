import { expect, test } from "vitest";
import {
  MAX_OPEN_ROOMS,
  MAX_WAITING_PER_PERSON,
  MIX_FROM_PLAYER,
  PLAYER_AWAY_MS,
  RESULTS_FROM_PLAYER,
  ROOM_INACTIVE_MS,
  SEARCH_TEXT_MAX,
  START_TIMEOUT_MS,
  VOTE_COOLDOWN_MS,
  VOTE_LENGTH_MS,
} from "../../src/domain/limits.ts";

test("matches the numbers in the approved design", () => {
  expect(MAX_WAITING_PER_PERSON).toBe(5);
  expect(MAX_OPEN_ROOMS).toBe(20);
  expect(VOTE_LENGTH_MS).toBe(30_000);
  expect(VOTE_COOLDOWN_MS).toBe(300_000);
  expect(START_TIMEOUT_MS).toBe(60_000);
  expect(ROOM_INACTIVE_MS).toBe(259_200_000);
  expect(PLAYER_AWAY_MS).toBe(259_200_000);
  expect(SEARCH_TEXT_MAX).toBe(200);
  expect(RESULTS_FROM_PLAYER).toBe(15);
  expect(MIX_FROM_PLAYER).toBe(60);
});
