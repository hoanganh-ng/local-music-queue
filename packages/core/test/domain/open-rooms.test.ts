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
    turn: 1,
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
  expect(rooms.find(roomNo(0).code)).toEqual({ room: roomNo(0), isSleeping: false });
  rooms.close(roomNo(0).id);
  expect(rooms.find(roomNo(0).code)).toBeNull();
  expect(rooms.find(roomNo(1).code)).toBeNull();
});
test("open and sleeping rooms survive being saved and restored", () => {
  rooms.open(roomNo(0));
  rooms.open(roomNo(1));
  rooms.sleep({ id: roomNo(0).id, turn: 2 });
  expect(rooms.toSnapshot()).toEqual({ rooms: [roomNo(1)], sleeping: [{ ...roomNo(0), turn: 2 }] });
  expect(OpenRooms.restore(roundTrip(rooms.toSnapshot())).toSnapshot()).toEqual(rooms.toSnapshot());
});

/** Room 0 sleeps, for the first time. */
function oneAsleep(): void {
  rooms.open(roomNo(0));
  rooms.sleep({ id: roomNo(0).id, turn: 2 });
}

test("a sleeping room holds no place, and keeps its code from every other room", () => {
  oneAsleep();
  const found = { room: { ...roomNo(0), turn: 2 }, isSleeping: true };
  expect(rooms.find(roomNo(0).code)).toEqual(found);
  expect(rooms.get(roomNo(0).id)).toEqual(found);
  expect(rooms.onPlayer(roomNo(0).playerId)).toEqual(found);
  expect(rooms.ofOwner(roomNo(0).ownerId)).toBeNull();
  expect(rooms.open({ ...roomNo(1), code: roomNo(0).code })).toEqual({
    ok: false,
    reason: "code-taken",
  });
  for (let i = 1; i <= 20; i++) expect(rooms.open(roomNo(i)).ok).toBe(true);
});
test("waking takes a place again under the same ID and code, one turn later", () => {
  oneAsleep();
  const room = { ...roomNo(0), turn: 3 };
  expect(rooms.wake(room.id)).toEqual({ ok: true, room });
  expect(rooms.toSnapshot()).toEqual({ rooms: [room], sleeping: [] });
});
test("waking is refused while the service is full or another room of the owner is open", () => {
  oneAsleep();
  rooms.open({ ...roomNo(1), ownerId: roomNo(0).ownerId });
  for (let i = 2; i <= 20; i++) rooms.open(roomNo(i));
  const before = rooms.toSnapshot();
  expect(rooms.wake(roomNo(0).id)).toEqual({ ok: false, reason: "other-room-open" });
  rooms.close(roomNo(1).id);
  rooms.open(roomNo(1));
  expect(rooms.wake(roomNo(0).id)).toEqual({ ok: false, reason: "service-full" });
  expect(rooms.toSnapshot().sleeping).toEqual(before.sleeping);
});
test("a late step of an earlier sleep changes nothing", () => {
  oneAsleep();
  rooms.wake(roomNo(0).id);
  const awake = rooms.toSnapshot();
  rooms.sleep({ id: roomNo(0).id, turn: 2 });
  rooms.sleep({ id: roomNo(0).id, turn: 3 });
  rooms.sleep({ id: roomNo(1).id, turn: 2 });
  expect(rooms.toSnapshot()).toEqual(awake);
  rooms.sleep({ id: roomNo(0).id, turn: 4 });
  const asleep = rooms.toSnapshot();
  rooms.sleep({ id: roomNo(0).id, turn: 4 });
  expect(rooms.toSnapshot()).toEqual(asleep);
});
test("closing forgets a sleeping room, and its code is free", () => {
  oneAsleep();
  rooms.close(roomNo(0).id);
  expect(rooms.toSnapshot()).toEqual({ rooms: [], sleeping: [] });
  expect(rooms.open({ ...roomNo(1), code: roomNo(0).code }).ok).toBe(true);
});
