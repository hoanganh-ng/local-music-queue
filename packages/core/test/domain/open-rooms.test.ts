import { beforeEach, expect, test } from "vitest";
import { makeCode } from "../../src/domain/code.ts";
import { personId, playerId, roomId } from "../../src/domain/ids.ts";
import { ROOM_CODE_LENGTH } from "../../src/domain/limits.ts";
import { type OpenRoom, OpenRooms } from "../../src/domain/open-rooms.ts";
import { roundTrip } from "./builders.ts";

let rooms: OpenRooms;

beforeEach(() => {
  rooms = OpenRooms.empty();
});

function roomNo(number: number): OpenRoom {
  const bytes = Uint8Array.of(0, 0, 0, 0, Math.floor(number / 10), number % 10);
  const code = makeCode(bytes, ROOM_CODE_LENGTH);
  if (code === null) {
    throw new Error("Invalid fixture room code");
  }
  return {
    id: roomId(`room-${number}`),
    code,
    ownerId: personId(`owner-${number}`),
    playerId: playerId(`player-${number}`),
  };
}

test("opens at most 20 rooms, and one more when a place is free", () => {
  for (let i = 0; i < 20; i++) expect(rooms.open(roomNo(i)).ok).toBe(true);
  expect(rooms.open(roomNo(20))).toEqual({ ok: false, reason: "service-full" });
  rooms.close(roomNo(3).id);
  expect(rooms.open(roomNo(20)).ok).toBe(true);
});
test("leads an owner back to their open room, even when full", () => {
  for (let i = 0; i < 20; i++) rooms.open(roomNo(i));
  const { ownerId, playerId } = roomNo(0);
  expect(rooms.open({ ...roomNo(99), ownerId, playerId })).toEqual({
    ok: true,
    room: roomNo(0),
    isNew: false,
  });
});
test("refuses an owner a second room on another player", () => {
  rooms.open(roomNo(0));
  expect(rooms.open({ ...roomNo(1), ownerId: roomNo(0).ownerId })).toEqual({
    ok: false,
    reason: "other-room-open",
  });
});
test("refuses a code that is in use", () => {
  rooms.open(roomNo(0));
  expect(rooms.open({ ...roomNo(1), code: roomNo(0).code })).toEqual({
    ok: false,
    reason: "code-taken",
  });
});
test("a wrong code and an ended room look the same", () => {
  rooms.open(roomNo(0));
  expect(rooms.find(roomNo(0).code)).toEqual(roomNo(0));
  rooms.close(roomNo(0).id);
  expect(rooms.find(roomNo(0).code)).toBeNull();
  expect(rooms.find(roomNo(1).code)).toBeNull();
});
test("open rooms survive being saved and restored", () => {
  rooms.open(roomNo(0));
  expect(OpenRooms.restore(roundTrip(rooms.toSnapshot())).toSnapshot()).toEqual(rooms.toSnapshot());
});
