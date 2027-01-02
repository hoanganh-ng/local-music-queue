import type { PairingId } from "../domain/ids.ts";
import { Room } from "../domain/room.ts";
import type { NewRoom } from "../ports/room-steps.ts";
import type { RoomRecord } from "../ports/room-store.ts";
import type { RoomDeps } from "./messages.ts";
import { RoomWork } from "./room-work.ts";

export function createRoom(deps: RoomDeps, { place, owner, pairing }: NewRoom): Promise<void> {
  return deps.rooms.change(place.id, (saved) => {
    if (saved !== null) throw new Error("Room ID is already used");
    const now = deps.now();
    const work = new RoomWork(emptyRecord(Room.open({ ...place, now }), pairing), now, deps.newId);
    work.log(work.room.arrive(owner, now));
    // Here only once a page connects. The speaker's absence is no loss, so it is not logged.
    work.room.leave(owner.id, now);
    work.room.playerLost(now);
    const { record, log, wakeAt } = work.finish([]);
    return { save: { record, log }, wakeAt, reply: undefined };
  });
}

function emptyRecord(room: Room, pairing: PairingId): RoomRecord {
  return {
    room: room.toSnapshot(),
    pairing,
    name: null,
    player: null,
    hasHadPlayer: false,
    commandNumber: 0,
    lookupCount: 0,
    positionReport: 0,
    logCount: 0,
    lookups: [],
    results: [],
    askedAt: [],
    commands: [],
    isClosing: false,
  };
}
