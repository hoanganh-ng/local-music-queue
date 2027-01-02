import { AttemptLimit, type AttemptLimitSnapshot } from "./attempt-limit.ts";
import type { Code } from "./code.ts";
import type { AttemptKey, EpochMs, PairingId, PersonId, PlayerId, RoomId } from "./ids.ts";
import { MAX_WRONG_PAIRING_CODES, MAX_WRONG_ROOM_CODES } from "./limits.ts";
import { type OpenRoom, OpenRooms, type OpenRoomsSnapshot } from "./open-rooms.ts";
import { type Outcome, refuse } from "./outcome.ts";
import { type Paired, Pairings, type PairingsSnapshot } from "./pairings.ts";
import type { PlayerName } from "./player-name.ts";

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
    pairing: PairingId;
    attemptKey: AttemptKey;
    now: EpochMs;
  }): Outcome<
    "too-many-attempts" | "wrong-code" | "too-many-players",
    { readonly playerId: PlayerId }
  > {
    return this.#wrongPairingCodes.isBlocked(claim.attemptKey, claim.now)
      ? refuse("too-many-attempts")
      : this.#pairings.claim(claim);
  }

  /** Ends the room that is open on this player, never one on another. */
  unpair(ownerId: PersonId, pairing: PairingId): Paired | null {
    const unpaired = this.#pairings.unpair(ownerId, pairing);
    const room = unpaired === null ? null : this.roomOn(unpaired);
    if (room !== null) {
      this.#openRooms.close(room.id);
    }
    return unpaired;
  }

  namePlayer(
    ownerId: PersonId,
    pairing: PairingId,
    name: PlayerName | null,
  ): ReturnType<Pairings["name"]> {
    return this.#pairings.name(ownerId, pairing, name);
  }

  startRoom(
    room: OpenRoom,
    isPlayerOnline: boolean,
  ): Outcome<
    "no-such-speaker" | "player-offline" | "other-room-open" | "service-full" | "code-taken",
    { readonly room: OpenRoom; readonly isNew: boolean }
  > {
    const paired = this.#pairings.ofPlayer(room.playerId);
    if (paired === null || paired.ownerId !== room.ownerId) {
      return refuse("no-such-speaker");
    }
    // Before another room comes into question, so that none ends for a player that is offline.
    if (!isPlayerOnline && this.roomOn(paired) === null) {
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

  /** In the order they were paired. */
  playersOf(owner: PersonId): readonly Paired[] {
    return this.#pairings.ofOwner(owner);
  }

  findPlayer(owner: PersonId, pairing: PairingId): Paired | null {
    return this.#pairings.find(owner, pairing);
  }

  roomOf(owner: PersonId): OpenRoom | null {
    return this.#openRooms.ofOwner(owner);
  }

  roomOn({ ownerId, playerId }: Paired): OpenRoom | null {
    const room = this.#openRooms.ofOwner(ownerId);
    return room?.playerId === playerId ? room : null;
  }

  /** What the player of this room is called. Undefined if the room has no place. */
  nameOf(id: RoomId): PlayerName | null | undefined {
    const room = this.#openRooms.get(id);
    return room === null ? undefined : (this.#pairings.ofPlayer(room.playerId)?.name ?? null);
  }

  whereToGo(
    playerId: PlayerId,
  ): "unpaired" | "wait" | { readonly room: OpenRoom; readonly pairing: PairingId } {
    const paired = this.#pairings.ofPlayer(playerId);
    if (paired === null) {
      return "unpaired";
    }
    const room = this.roomOn(paired);
    return room === null ? "wait" : { room, pairing: paired.pairing };
  }
}
