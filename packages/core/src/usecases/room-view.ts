import type { Code } from "../domain/code.ts";
import type { EpochMs, PersonId } from "../domain/ids.ts";
import type { Role } from "../domain/members.ts";
import type { RoomRecord } from "../ports/room-store.ts";

export type RoomView = {
  readonly code: Code;
  readonly role: Role;
  readonly volume: number;
  readonly isSpeakerOnline: boolean;
};

export type ScreenView = { readonly code: Code };

export function roomView(record: RoomRecord, person: PersonId, _now: EpochMs): RoomView {
  const { code, members, volume } = record.room;
  const member = members.members.find(({ id }) => id === person);
  if (member === undefined) throw new Error("Only members have a view of the room");
  return { code, role: member.role, volume, isSpeakerOnline: record.player !== null };
}

export function screenView(record: RoomRecord): ScreenView {
  return { code: record.room.code };
}
