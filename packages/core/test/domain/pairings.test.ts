import { beforeEach, expect, test } from "vitest";
import { parseCode } from "../../src/domain/code.ts";
import {
  type EpochMs,
  type PersonId,
  type PlayerId,
  pairingId,
  personId,
  playerId,
} from "../../src/domain/ids.ts";
import { PAIRING_CODE_LENGTH } from "../../src/domain/limits.ts";
import { Pairings } from "../../src/domain/pairings.ts";
import { parsePlayerName } from "../../src/domain/player-name.ts";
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

function claim(by: PersonId, { now = T0, id = "pairing-1" }: { now?: EpochMs; id?: string } = {}) {
  return p.claim({ code, by, pairing: pairingId(id), now });
}

function pairUp(owner: PersonId, player: PlayerId) {
  p.offerCode(player, code, T0);
  claim(owner);
}

test("a code works once", () => {
  p.offerCode(player1, code, T0);
  expect(claim(ana)).toEqual({ ok: true, playerId: player1 });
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
test("a person's players stay paired beside each other, each with its own name", () => {
  pairUp(ana, player1);
  p.offerCode(player2, code, T0);
  expect(claim(ana, { id: "pairing-2" })).toEqual({ ok: true, playerId: player2 });
  const named = { ok: true };
  const it = parsePlayerName("IT");
  if (!it.ok) throw new Error(it.reason);
  expect(p.name(ana, pairingId("pairing-2"), it.name)).toEqual(named);
  expect(p.ofOwner(ana)).toEqual([
    { pairing: "pairing-1", ownerId: ana, playerId: player1, name: null },
    { pairing: "pairing-2", ownerId: ana, playerId: player2, name: "IT" },
  ]);
  expect(Pairings.restore(roundTrip(p.toSnapshot())).ofOwner(ana)).toEqual(p.ofOwner(ana));
});
test("only its owner finds, names or unpairs a player", () => {
  pairUp(ana, player1);
  const id = pairingId("pairing-1");
  expect(p.find(ben, id)).toBeNull();
  expect(p.name(ben, id, null)).toEqual({ ok: false, reason: "no-such-speaker" });
  expect(p.unpair(ben, id)).toBeNull();
  expect(p.unpair(ana, id)).toMatchObject({ playerId: player1 });
  expect(p.ofPlayer(player1)).toBeNull();
  expect(p.offerCode(player1, code, T0).ok).toBe(true);
});
