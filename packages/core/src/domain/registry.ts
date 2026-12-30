import { AttemptLimit, type AttemptLimitSnapshot } from "./attempt-limit.ts";
import type { Code } from "./code.ts";
import type { AttemptKey, EpochMs, PersonId, PlayerId, RoomId } from "./ids.ts";
import { MAX_WRONG_PAIRING_CODES, MAX_WRONG_ROOM_CODES } from "./limits.ts";
import { type OpenRoom, OpenRooms, type OpenRoomsSnapshot } from "./open-rooms.ts";
import { type Outcome, refuse } from "./outcome.ts";
import { Pairings, type PairingsSnapshot } from "./pairings.ts";

export type RegistrySnapshot = {
  readonly pairings: PairingsSnapshot;
  readonly openRooms: OpenRoomsSnapshot;
  readonly wrongPairingCodes: AttemptLimitSnapshot;
  readonly wrongRoomCodes: AttemptLimitSnapshot;
};

export class Registry {
  readonly #pairings: Pairings;
  readonly #openRooms: OpenRooms;
  readonly #wrongPairingCodes: AttemptLimit;
  readonly #wrongRoomCodes: AttemptLimit;

  private constructor(
    pairings: Pairings,
    openRooms: OpenRooms,
    wrongPairingCodes: AttemptLimit,
    wrongRoomCodes: AttemptLimit,
  ) {
    this.#pairings = pairings;
    this.#openRooms = openRooms;
    this.#wrongPairingCodes = wrongPairingCodes;
    this.#wrongRoomCodes = wrongRoomCodes;
  }

  static empty(): Registry {
    return new Registry(
      Pairings.empty(),
      OpenRooms.empty(),
      AttemptLimit.empty(MAX_WRONG_PAIRING_CODES),
      AttemptLimit.empty(MAX_WRONG_ROOM_CODES),
    );
  }

  static restore(s: RegistrySnapshot): Registry {
    return new Registry(
      Pairings.restore(s.pairings),
      OpenRooms.restore(s.openRooms),
      AttemptLimit.restore(MAX_WRONG_PAIRING_CODES, s.wrongPairingCodes),
      AttemptLimit.restore(MAX_WRONG_ROOM_CODES, s.wrongRoomCodes),
    );
  }

  toSnapshot(): RegistrySnapshot {
    return {
      pairings: this.#pairings.toSnapshot(),
      openRooms: this.#openRooms.toSnapshot(),
      wrongPairingCodes: this.#wrongPairingCodes.toSnapshot(),
      wrongRoomCodes: this.#wrongRoomCodes.toSnapshot(),
    };
  }

  offerPairingCode(
    playerId: PlayerId,
    code: Code,
    now: EpochMs,
  ): ReturnType<Pairings["offerCode"]> {
    return this.#pairings.offerCode(playerId, code, now);
  }

  pair(claim: {
    code: Code;
    by: PersonId;
    attemptKey: AttemptKey;
    replace: boolean;
    now: EpochMs;
  }): Outcome<
    "too-many-attempts" | "wrong-code" | "has-player",
    {
      readonly playerId: PlayerId;
      readonly replaced: PlayerId | null;
      readonly endedRoom: OpenRoom | null;
    }
  > {
    if (this.#wrongPairingCodes.isBlocked(claim.attemptKey, claim.now)) {
      return refuse("too-many-attempts");
    }
    const result = this.#pairings.claim(claim);
    if (!result.ok) {
      return result;
    }

    const endedRoom = result.replaced === null ? null : this.#endRoomOf(claim.by);
    return { ...result, endedRoom };
  }

  unpair(ownerId: PersonId): {
    readonly unpaired: PlayerId | null;
    readonly endedRoom: OpenRoom | null;
  } {
    const unpaired = this.#pairings.unpair(ownerId);
    const endedRoom = this.#endRoomOf(ownerId);
    return { unpaired, endedRoom };
  }

  startRoom(
    room: OpenRoom,
    isPlayerOnline: boolean,
  ): Outcome<
    "no-player" | "player-offline" | "service-full" | "code-taken",
    { readonly room: OpenRoom; readonly isNew: boolean }
  > {
    const existing = this.#openRooms.ofOwner(room.ownerId);
    if (existing !== null) {
      return { ok: true, room: existing, isNew: false };
    }
    if (this.#pairings.playerOf(room.ownerId) === null) {
      return refuse("no-player");
    }
    if (!isPlayerOnline) {
      return refuse("player-offline");
    }
    return this.#openRooms.open(room);
  }

  closeRoom(id: RoomId): void {
    this.#openRooms.close(id);
  }

  findRoom(
    code: Code,
    attemptKey: AttemptKey,
    now: EpochMs,
  ): Outcome<"too-many-attempts" | "no-such-room", { readonly room: OpenRoom }> {
    if (this.#wrongRoomCodes.isBlocked(attemptKey, now)) {
      return refuse("too-many-attempts");
    }
    const room = this.#openRooms.find(code);
    return room === null ? refuse("no-such-room") : { ok: true, room };
  }

  recordWrongCode(kind: "pairing" | "room", attemptKey: AttemptKey, now: EpochMs): void {
    const limit = kind === "pairing" ? this.#wrongPairingCodes : this.#wrongRoomCodes;
    limit.recordFailure(attemptKey, now);
  }

  playerOf(owner: PersonId): PlayerId | null {
    return this.#pairings.playerOf(owner);
  }

  roomOf(owner: PersonId): OpenRoom | null {
    return this.#openRooms.ofOwner(owner);
  }

  whereToGo(playerId: PlayerId): "unpaired" | "wait" | OpenRoom {
    const ownerId = this.#pairings.ownerOf(playerId);
    return ownerId === null ? "unpaired" : (this.#openRooms.ofOwner(ownerId) ?? "wait");
  }

  #endRoomOf(ownerId: PersonId): OpenRoom | null {
    const room = this.#openRooms.ofOwner(ownerId);
    if (room !== null) {
      this.#openRooms.close(room.id);
    }
    return room;
  }
}
