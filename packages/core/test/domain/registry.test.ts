import { beforeEach, expect, test } from "vitest";
import { type Code, parseCode } from "../../src/domain/code.ts";
import {
  type AttemptKey,
  attemptKey,
  type PersonId,
  type PlayerId,
  pairingId,
  personId,
  playerId,
  roomId,
} from "../../src/domain/ids.ts";
import { PAIRING_CODE_LENGTH, ROOM_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { OpenRoom } from "../../src/domain/open-rooms.ts";
import { Registry } from "../../src/domain/registry.ts";
import { roundTrip, T0 } from "./builders.ts";

const ana = personId("ana");
const player1 = playerId("player-1");
const player2 = playerId("player-2");
const keyA = attemptKey("key-a");
const keyB = attemptKey("key-b");
const code = fixtureCode("ABCDEFGH", PAIRING_CODE_LENGTH);
const wrong = fixtureCode("23456789", PAIRING_CODE_LENGTH);
const room1: OpenRoom = {
  id: roomId("room-1"),
  code: fixtureCode("234567", ROOM_CODE_LENGTH),
  ownerId: ana,
  playerId: player1,
  turn: 1,
};
const pairing1 = pairingId("pairing-player-1");
const pairing2 = pairingId("pairing-player-2");
let reg: Registry;

beforeEach(() => {
  reg = Registry.empty();
});

function fixtureCode(value: string, length: number): Code {
  const parsed = parseCode(value, length);
  if (parsed === null) {
    throw new Error("Invalid fixture code");
  }
  return parsed;
}

function pairUp(owner: PersonId, player: PlayerId) {
  reg.offerPairingCode(player, code, T0);
  reg.pair({ code, by: owner, pairing: pairingId(`pairing-${player}`), attemptKey: keyA, now: T0 });
}

function guess(key: AttemptKey, code: Code) {
  return reg.pair({ code, by: ana, pairing: pairing1, attemptKey: key, now: T0 });
}

test("needs a paired player that is online", () => {
  expect(reg.startRoom(room1, true, null)).toEqual({ ok: false, reason: "no-such-speaker" });
  pairUp(ana, player1);
  expect(reg.startRoom(room1, false, null)).toEqual({ ok: false, reason: "player-offline" });
  expect(reg.whereToGo(player1)).toBe("wait");
  expect(reg.startRoom(room1, true, null).ok).toBe(true);
  expect(reg.whereToGo(player1)).toEqual({ room: room1, pairing: pairing1 });
});
test("leads an owner to their open room even when the player is offline", () => {
  pairUp(ana, player1);
  reg.startRoom(room1, true, null);
  expect(reg.startRoom({ ...room1, id: roomId("other") }, false, null)).toEqual({
    ok: true,
    room: room1,
    isNew: false,
  });
});
test("a wrong code changes nothing by itself, and once recorded leaves no account ID", () => {
  const before = reg.toSnapshot();
  expect(guess(keyA, wrong)).toEqual({ ok: false, reason: "wrong-code" });
  expect(reg.findRoom(wrong, keyA, T0)).toEqual({ ok: false, reason: "no-such-room" });
  expect(reg.toSnapshot()).toEqual(before);
  reg.recordWrongCode("pairing", keyA, T0);
  expect(JSON.stringify(reg.toSnapshot())).not.toContain(ana);
});
test("stops guessing pairing codes after 5 wrong ones, even when a later guess is right", () => {
  for (let i = 0; i < 5; i++) reg.recordWrongCode("pairing", keyA, T0);
  reg.offerPairingCode(player1, code, T0);
  reg = Registry.restore(roundTrip(reg.toSnapshot()));
  expect(guess(keyA, code)).toEqual({ ok: false, reason: "too-many-attempts" });
  expect(guess(keyB, code).ok).toBe(true);
});
test("stops guessing room codes after 10 wrong ones, counted apart from pairing codes", () => {
  pairUp(ana, player1);
  reg.startRoom(room1, true, null);
  for (let i = 0; i < 9; i++) reg.recordWrongCode("room", keyA, T0);
  reg.recordWrongCode("pairing", keyA, T0);
  expect(reg.findRoom(room1.code, keyA, T0)).toEqual({ ok: true, room: room1 });
  reg.recordWrongCode("room", keyA, T0);
  reg = Registry.restore(roundTrip(reg.toSnapshot()));
  expect(reg.findRoom(room1.code, keyA, T0)).toEqual({ ok: false, reason: "too-many-attempts" });
});
test("the owner's other players wait, and unpairing one of them ends nothing", () => {
  pairUp(ana, player1);
  pairUp(ana, player2);
  reg.startRoom(room1, true, null);
  expect(reg.whereToGo(player2)).toBe("wait");
  const other = { ...room1, id: roomId("room-2"), playerId: player2 };
  expect(reg.startRoom(other, false, null)).toEqual({ ok: false, reason: "player-offline" });
  expect(reg.startRoom(other, true, null)).toEqual({ ok: false, reason: "other-room-open" });
  reg.unpair(ana, pairing2);
  expect(reg.whereToGo(player2)).toBe("unpaired");
  expect(reg.roomOf(ana)).toEqual(room1);
  reg.unpair(ana, pairing1);
  expect(reg.roomOf(ana)).toBeNull();
});
test("nobody starts a room on another person's player", () => {
  pairUp(ana, player1);
  const theirs = { ...room1, ownerId: personId("ben") };
  expect(reg.startRoom(theirs, true, null)).toEqual({ ok: false, reason: "no-such-speaker" });
});
test("closing a room keeps the pairing and frees the code", () => {
  pairUp(ana, player1);
  reg.startRoom(room1, true, null);
  reg.closeRoom(room1.id);
  reg.closeRoom(room1.id);
  expect(reg.whereToGo(player1)).toBe("wait");
  expect(reg.startRoom(room1, true, null)).toMatchObject({ ok: true, isNew: true });
});
test("survives being saved and restored", () => {
  pairUp(ana, player1);
  reg.startRoom(room1, true, null);
  expect(Registry.restore(roundTrip(reg.toSnapshot())).toSnapshot()).toEqual(reg.toSnapshot());
});

const asleep = { id: room1.id, turn: 2 };

/** The first player's room sleeps, for the first time. */
function oneAsleep(): void {
  pairUp(ana, player1);
  reg.startRoom(room1, true, null);
  reg.sleepRoom(asleep);
}

test("a sleeping room is known by its player and its code, but no player is sent to it", () => {
  oneAsleep();
  const room = { ...room1, turn: 2 };
  const [paired] = reg.playersOf(ana);
  expect(paired && reg.roomOn(paired)).toEqual({ room, isSleeping: true });
  expect(reg.findRoom(room1.code, keyA, T0)).toEqual({ ok: true, room });
  expect(reg.nameOf(room1.id)).toBeNull();
  expect(reg.whereToGo(player1)).toBe("wait");
  expect(reg.roomOf(ana)).toBeNull();
});
test("the owner wakes the sleeping room that was shown", () => {
  oneAsleep();
  const room = { ...room1, turn: 3 };
  const other = { ...room1, id: roomId("other") };
  expect(reg.startRoom(other, true, asleep)).toEqual({ ok: true, room, isNew: true });
  expect(reg.whereToGo(player1)).toEqual({ room, pairing: pairing1 });
});
test("a start that saw no room does not wake a sleeping one", () => {
  oneAsleep();
  const before = reg.toSnapshot();
  expect(reg.startRoom(room1, true, null)).toEqual({ ok: false, reason: "stale-confirmation" });
  expect(reg.toSnapshot()).toEqual(before);
});
test("a start that saw an earlier sleep does not wake a room that has been awake since", () => {
  oneAsleep();
  reg.startRoom(room1, true, asleep);
  reg.sleepRoom({ ...asleep, turn: 4 });
  expect(reg.startRoom(room1, true, asleep)).toEqual({ ok: false, reason: "stale-confirmation" });
});
test("a start that saw a sleeping room does not make a new one in its place", () => {
  oneAsleep();
  reg.closeRoom(room1.id);
  expect(reg.startRoom(room1, true, asleep)).toEqual({ ok: false, reason: "stale-confirmation" });
});
test("a sleeping room is not woken for a player that is offline", () => {
  oneAsleep();
  expect(reg.startRoom(room1, false, asleep)).toEqual({ ok: false, reason: "player-offline" });
});
test("unpairing forgets a sleeping room, and its code is free", () => {
  oneAsleep();
  reg.unpair(ana, pairing1);
  expect(reg.toSnapshot().openRooms).toEqual({ rooms: [], sleeping: [] });
  expect(reg.findRoom(room1.code, keyA, T0)).toEqual({ ok: false, reason: "no-such-room" });
});
test("two players of one owner each have their own room, one open and one sleeping", () => {
  oneAsleep();
  pairUp(ana, player2);
  const other = {
    ...room1,
    id: roomId("room-2"),
    code: fixtureCode("765432", ROOM_CODE_LENGTH),
    playerId: player2,
  };
  expect(reg.startRoom(other, true, null)).toMatchObject({ ok: true, isNew: true });
  expect(reg.playersOf(ana).map((paired) => reg.roomOn(paired))).toEqual([
    { room: { ...room1, turn: 2 }, isSleeping: true },
    { room: other, isSleeping: false },
  ]);
  expect(reg.startRoom(room1, true, asleep)).toEqual({ ok: false, reason: "other-room-open" });
});
