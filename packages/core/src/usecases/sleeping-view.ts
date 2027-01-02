import type { Code } from "../domain/code.ts";
import type { EpochMs, PairingId, PersonId } from "../domain/ids.ts";
import type { Role } from "../domain/members.ts";
import { isOpenTurn } from "../domain/open-rooms.ts";
import type { PlayerName } from "../domain/player-name.ts";
import { Room } from "../domain/room.ts";
import type { RoomRecord } from "../ports/room-store.ts";
import { nameOf, type RoomView, roomView, turnOf } from "./room-view.ts";

export type SleepingView = {
  readonly code: Code;
  readonly name: PlayerName | null;
  readonly speaker: PairingId | null; // only for the owner, as in RoomView
  readonly role: Role;
  readonly owner: string; // the owner's display name
  readonly turn: number;
  readonly songs: number; // the waiting ones and the current one
  readonly keptUntil: EpochMs;
};

export type PageView =
  | { readonly type: "room"; readonly view: RoomView }
  | { readonly type: "sleeping"; readonly view: SleepingView };

/** What a member's page shows now: the open room, or that it sleeps. */
export function pageView(record: RoomRecord, person: PersonId, now: EpochMs): PageView {
  return isOpenTurn(turnOf(record))
    ? { type: "room", view: roomView(record, person, now) }
    : { type: "sleeping", view: sleepingView(record, person) };
}

function sleepingView(record: RoomRecord, person: PersonId): SleepingView {
  const { code, members, playback } = record.room;
  const role = members.members.find(({ id }) => id === person)?.role;
  if (role === undefined) throw new Error("Only members have a view of the room");
  return {
    code,
    name: record.name ?? null,
    speaker: role === "owner" ? record.pairing : null,
    role,
    owner: nameOf(members, members.ownerId),
    turn: turnOf(record),
    songs: playback.queue.entries.length + (playback.current === null ? 0 : 1),
    keptUntil: Room.restore(record.room).keptUntil,
  };
}
