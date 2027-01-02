import type { Code } from "./code.ts";
import type { PersonId, PlayerId, RoomId } from "./ids.ts";
import { MAX_OPEN_ROOMS } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";

export type OpenRoom = {
  readonly id: RoomId;
  readonly code: Code;
  readonly ownerId: PersonId;
  readonly playerId: PlayerId;
};
export type OpenRoomsSnapshot = { readonly rooms: readonly OpenRoom[] };

export class OpenRooms {
  readonly #rooms: Map<RoomId, OpenRoom>;

  private constructor(snapshot: OpenRoomsSnapshot) {
    this.#rooms = new Map(snapshot.rooms.map((room) => [room.id, { ...room }]));
  }

  static empty(): OpenRooms {
    return new OpenRooms({ rooms: [] });
  }

  static restore(s: OpenRoomsSnapshot): OpenRooms {
    return new OpenRooms(s);
  }

  toSnapshot(): OpenRoomsSnapshot {
    return { rooms: Array.from(this.#rooms.values(), (room) => ({ ...room })) };
  }

  open(
    room: OpenRoom,
  ): Outcome<
    "other-room-open" | "service-full" | "code-taken",
    { readonly room: OpenRoom; readonly isNew: boolean }
  > {
    const existing = this.ofOwner(room.ownerId);
    if (existing !== null) {
      return existing.playerId === room.playerId
        ? { ok: true, room: existing, isNew: false }
        : refuse("other-room-open");
    }
    if (this.#rooms.size >= MAX_OPEN_ROOMS) {
      return refuse("service-full");
    }
    if (this.find(room.code) !== null) {
      return refuse("code-taken");
    }
    if (this.#rooms.has(room.id)) {
      throw new Error("Room ID is already open");
    }

    this.#rooms.set(room.id, { ...room });
    return { ok: true, room, isNew: true };
  }

  close(id: RoomId): void {
    this.#rooms.delete(id);
  }

  get(id: RoomId): OpenRoom | null {
    const room = this.#rooms.get(id);
    return room === undefined ? null : { ...room };
  }

  ofOwner(ownerId: PersonId): OpenRoom | null {
    for (const room of this.#rooms.values()) {
      if (room.ownerId === ownerId) {
        return { ...room };
      }
    }
    return null;
  }

  find(code: Code): OpenRoom | null {
    for (const room of this.#rooms.values()) {
      if (room.code === code) {
        return { ...room };
      }
    }
    return null;
  }
}
