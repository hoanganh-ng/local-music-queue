import type { Code } from "./code.ts";
import type { PersonId, PlayerId, RoomId } from "./ids.ts";
import { MAX_OPEN_ROOMS } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";

export type OpenRoom = {
  readonly id: RoomId;
  readonly code: Code;
  readonly ownerId: PersonId;
  readonly playerId: PlayerId;
  /** 1 for a new room, one more each time it falls asleep or wakes: odd while open. */
  readonly turn: number;
};
/** A room as it was shown to someone, or as one step found it. */
export type Seen = { readonly id: RoomId; readonly turn: number };

/** A room and its place count alike, so this one rule holds for both. */
export function isOpenTurn(turn: number): boolean {
  return turn % 2 === 1;
}

export function isSameSeen(a: Seen | null, b: Seen | null): boolean {
  return a?.id === b?.id && a?.turn === b?.turn;
}

export type FoundRoom = { readonly room: OpenRoom; readonly isSleeping: boolean };
export type OpenRoomsSnapshot = {
  readonly rooms: readonly OpenRoom[];
  readonly sleeping: readonly OpenRoom[]; // these hold no place
};

export class OpenRooms {
  readonly #rooms: Map<RoomId, OpenRoom>;
  readonly #sleeping: Map<RoomId, OpenRoom>;

  private constructor({ rooms, sleeping }: OpenRoomsSnapshot) {
    this.#rooms = new Map(rooms.map((room) => [room.id, { ...room }]));
    this.#sleeping = new Map(sleeping.map((room) => [room.id, { ...room }]));
  }

  static empty(): OpenRooms {
    return new OpenRooms({ rooms: [], sleeping: [] });
  }

  static restore(s: OpenRoomsSnapshot): OpenRooms {
    return new OpenRooms(s);
  }

  toSnapshot(): OpenRoomsSnapshot {
    return {
      rooms: Array.from(this.#rooms.values(), (room) => ({ ...room })),
      sleeping: Array.from(this.#sleeping.values(), (room) => ({ ...room })),
    };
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
    if (this.get(room.id) !== null) {
      throw new Error("Room ID is already in use");
    }

    this.#rooms.set(room.id, { ...room });
    return { ok: true, room, isNew: true };
  }

  /** Takes a place again for a sleeping room. */
  wake(id: RoomId): Outcome<"other-room-open" | "service-full", { readonly room: OpenRoom }> {
    const asleep = this.#sleeping.get(id);
    if (asleep === undefined) throw new Error("Only a sleeping room can be woken");
    if (this.ofOwner(asleep.ownerId) !== null) return refuse("other-room-open");
    if (this.#rooms.size >= MAX_OPEN_ROOMS) return refuse("service-full");
    const room = { ...asleep, turn: asleep.turn + 1 };
    this.#sleeping.delete(id);
    this.#rooms.set(id, room);
    return { ok: true, room: { ...room } };
  }

  /** Frees the place of an open room. Only its next turn counts, so a late step changes nothing. */
  sleep({ id, turn }: Seen): void {
    const room = this.#rooms.get(id);
    if (room === undefined || room.turn + 1 !== turn) return;
    this.#rooms.delete(id);
    this.#sleeping.set(id, { ...room, turn });
  }

  /** Forgets the room, whether it is open or sleeping. */
  close(id: RoomId): void {
    this.#rooms.delete(id);
    this.#sleeping.delete(id);
  }

  get(id: RoomId): FoundRoom | null {
    return this.#findBy((room) => room.id === id);
  }

  onPlayer(id: PlayerId): FoundRoom | null {
    return this.#findBy((room) => room.playerId === id);
  }

  find(code: Code): FoundRoom | null {
    return this.#findBy((room) => room.code === code);
  }

  /** The owner's open room. They may have sleeping ones besides. */
  ofOwner(ownerId: PersonId): OpenRoom | null {
    for (const room of this.#rooms.values()) {
      if (room.ownerId === ownerId) {
        return { ...room };
      }
    }
    return null;
  }

  #findBy(isIt: (room: OpenRoom) => boolean): FoundRoom | null {
    for (const [rooms, isSleeping] of [
      [this.#rooms, false],
      [this.#sleeping, true],
    ] as const) {
      for (const room of rooms.values()) {
        if (isIt(room)) return { room: { ...room }, isSleeping };
      }
    }
    return null;
  }
}
