import { AttemptLimit, type AttemptLimitSnapshot } from "./attempt-limit.ts";
import type { Code } from "./code.ts";
import type { AttemptKey, EpochMs, PairingId, PersonId, PlayerId, RoomId } from "./ids.ts";
import { MAX_WRONG_PAIRING_CODES, MAX_WRONG_ROOM_CODES } from "./limits.ts";
import {
  type FoundRoom,
  type OpenRoom,
  OpenRooms,
  type OpenRoomsSnapshot,
  type Seen,
} from "./open-rooms.ts";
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

  /** Forgets the room on this player, open or sleeping, never one on another. */
  unpair(ownerId: PersonId, pairing: PairingId): Paired | null {
    const unpaired = this.#pairings.unpair(ownerId, pairing);
    const found = unpaired === null ? null : this.roomOn(unpaired);
    if (found !== null) {
      this.#openRooms.close(found.room.id);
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

  /**
   * Leads to the room that is open on this player, wakes the sleeping one that `wakes` names, or
   * opens this new one where the owner saw none. `isNew` if a place was taken just now.
   */
  startRoom(
    room: OpenRoom,
    isPlayerOnline: boolean,
    wakes: Seen | null,
  ): Outcome<
    | "no-such-speaker"
    | "stale-confirmation"
    | "player-offline"
    | "other-room-open"
    | "service-full"
    | "code-taken",
    { readonly room: OpenRoom; readonly isNew: boolean }
  > {
    const paired = this.#pairings.ofPlayer(room.playerId);
    if (paired === null || paired.ownerId !== room.ownerId) {
      return refuse("no-such-speaker");
    }
    const found = this.roomOn(paired);
    if (found !== null && !found.isSleeping) return { ok: true, room: found.room, isNew: false };
    if (found?.room.id !== wakes?.id || found?.room.turn !== wakes?.turn) {
      return refuse("stale-confirmation");
    }
    // Before another room comes into question, so that none sleeps for a player that is offline.
    if (!isPlayerOnline) return refuse("player-offline");
    if (found === null) return this.#openRooms.open(room);
    const woken = this.#openRooms.wake(found.room.id);
    return woken.ok ? { ...woken, isNew: true } : woken;
  }

  sleepRoom(asleep: Seen): void {
    this.#openRooms.sleep(asleep);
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
    const found = this.#openRooms.find(code);
    return found === null ? refuse("no-such-room") : { ok: true, room: found.room };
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

  /** The one that is open. */
  roomOf(owner: PersonId): OpenRoom | null {
    return this.#openRooms.ofOwner(owner);
  }

  roomOn({ playerId }: Paired): FoundRoom | null {
    return this.#openRooms.onPlayer(playerId);
  }

  find(id: RoomId): FoundRoom | null {
    return this.#openRooms.get(id);
  }

  /** What the player of this room is called. Undefined if the room is unknown. */
  nameOf(id: RoomId): PlayerName | null | undefined {
    const found = this.find(id);
    if (found === null) return undefined;
    return this.#pairings.ofPlayer(found.room.playerId)?.name ?? null;
  }

  whereToGo(
    playerId: PlayerId,
  ): "unpaired" | "wait" | { readonly room: OpenRoom; readonly pairing: PairingId } {
    const paired = this.#pairings.ofPlayer(playerId);
    if (paired === null) {
      return "unpaired";
    }
    const found = this.roomOn(paired);
    return found === null || found.isSleeping
      ? "wait"
      : { room: found.room, pairing: paired.pairing };
  }
}
