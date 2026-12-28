import { beforeEach, expect, test } from "vitest";
import { parseCode } from "../../src/domain/code.ts";
import {
  type EpochMs,
  type PersonId,
  type PlayerId,
  personId,
  playerId,
} from "../../src/domain/ids.ts";
import { PAIRING_CODE_LENGTH } from "../../src/domain/limits.ts";
import { Pairings } from "../../src/domain/pairings.ts";
import { MINUTE, roundTrip, T0 } from "./builders.ts";

const ana = personId("ana");
const ben = personId("ben");
const player1 = playerId("player-1");
const player2 = playerId("player-2");
const player3 = playerId("player-3");
const code = pairingCode("ABCDEFGH");
const code2 = pairingCode("23456789");
let p: Pairings;

beforeEach(() => {
  p = Pairings.empty();
});

function pairingCode(value: string) {
  const parsed = parseCode(value, PAIRING_CODE_LENGTH);
  if (parsed === null) {
    throw new Error("Invalid fixture pairing code");
  }
  return parsed;
}

function claim(
  by: PersonId,
  { now = T0, replace = false }: { now?: EpochMs; replace?: boolean } = {},
) {
  return p.claim({ code, by, replace, now });
}

function pairUp(owner: PersonId, player: PlayerId) {
  p.offerCode(player, code, T0);
  claim(owner);
}

test("a code works once", () => {
  p.offerCode(player1, code, T0);
  expect(claim(ana)).toMatchObject({ ok: true, playerId: player1, replaced: null });
  expect(claim(ben)).toEqual({ ok: false, reason: "wrong-code" });
});
test("a code expires after 10 minutes, and refusing it changes nothing", () => {
  p.offerCode(player1, code, T0);
  const before = p.toSnapshot();
  expect(claim(ana, { now: T0 + 10 * MINUTE })).toEqual({ ok: false, reason: "wrong-code" });
  expect(p.toSnapshot()).toEqual(before);
  expect(p.offerCode(player2, code, T0 + 10 * MINUTE).ok).toBe(true);
});
test("gives no code to a paired player, nor one another player shows", () => {
  pairUp(ana, player1);
  expect(p.offerCode(player1, code, T0)).toEqual({ ok: false, reason: "already-paired" });
  p.offerCode(player2, code, T0);
  expect(p.offerCode(player3, code, T0)).toEqual({ ok: false, reason: "code-taken" });
});
test("pairings survive being saved and restored", () => {
  pairUp(ana, player1);
  p.offerCode(player2, code, T0);
  expect(Pairings.restore(roundTrip(p.toSnapshot())).toSnapshot()).toEqual(p.toSnapshot());
});
test("a new code replaces the player's earlier one", () => {
  p.offerCode(player1, code, T0);
  p.offerCode(player1, code2, T0);
  expect(claim(ana)).toEqual({ ok: false, reason: "wrong-code" });
});
test("offering a pairing code drops expired codes from the snapshot", () => {
  p.offerCode(player1, code, T0);
  const now = T0 + 10 * MINUTE;
  expect(p.offerCode(player2, code2, now).ok).toBe(true);
  expect(p.toSnapshot().waiting).toEqual([
    { code: code2, playerId: player2, expiresAt: now + 10 * MINUTE },
  ]);
});
test("replacing a player needs confirmation and does not use up the code", () => {
  pairUp(ana, player1);
  p.offerCode(player2, code, T0);
  expect(claim(ana)).toEqual({ ok: false, reason: "has-player" });
  expect(claim(ana, { replace: true })).toMatchObject({
    ok: true,
    playerId: player2,
    replaced: player1,
  });
  expect(p.ownerOf(player1)).toBeNull();
});
