import type { Code } from "./code.ts";
import type { EpochMs, PairingId, PersonId, PlayerId } from "./ids.ts";
import { MAX_PLAYERS_PER_OWNER, PAIRING_CODE_LIFETIME_MS } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";
import type { PlayerName } from "./player-name.ts";

type WaitingCode = {
  readonly code: Code;
  readonly playerId: PlayerId;
  readonly expiresAt: EpochMs;
};

export type Paired = {
  readonly pairing: PairingId;
  readonly ownerId: PersonId;
  readonly playerId: PlayerId;
  readonly name: PlayerName | null;
};

export type PairingsSnapshot = {
  readonly waiting: readonly WaitingCode[];
  readonly paired: readonly Paired[]; // in the order they were paired
};

export class Pairings {
  readonly #waiting: Map<Code, WaitingCode>;
  readonly #paired: Map<PairingId, Paired>;

  private constructor(snapshot: PairingsSnapshot) {
    this.#waiting = new Map(snapshot.waiting.map((offer) => [offer.code, { ...offer }]));
    this.#paired = new Map(snapshot.paired.map((paired) => [paired.pairing, { ...paired }]));
  }

  static empty(): Pairings {
    return new Pairings({ waiting: [], paired: [] });
  }

  static restore(s: PairingsSnapshot): Pairings {
    return new Pairings(s);
  }

  toSnapshot(): PairingsSnapshot {
    return {
      waiting: Array.from(this.#waiting.values(), (offer) => ({ ...offer })),
      paired: Array.from(this.#paired.values(), (paired) => ({ ...paired })),
    };
  }

  offerCode(
    playerId: PlayerId,
    code: Code,
    now: EpochMs,
  ): Outcome<"already-paired" | "code-taken", { readonly expiresAt: EpochMs }> {
    if (this.ofPlayer(playerId) !== null) {
      return refuse("already-paired");
    }
    const waiting = this.#activeOffer(code, now);
    if (waiting !== null && waiting.playerId !== playerId) {
      return refuse("code-taken");
    }

    this.#dropOffers(playerId, now);
    const expiresAt = now + PAIRING_CODE_LIFETIME_MS;
    this.#waiting.set(code, { code, playerId, expiresAt });
    return { ok: true, expiresAt };
  }

  claim(claim: {
    code: Code;
    by: PersonId;
    pairing: PairingId;
    now: EpochMs;
  }): Outcome<"wrong-code" | "too-many-players", { readonly playerId: PlayerId }> {
    const offer = this.#activeOffer(claim.code, claim.now);
    if (offer === null) {
      return refuse("wrong-code");
    }
    if (this.ofOwner(claim.by).length >= MAX_PLAYERS_PER_OWNER) {
      return refuse("too-many-players");
    }
    const { pairing, by: ownerId } = claim;
    if (this.#paired.has(pairing)) {
      throw new Error("Pairing ID is already used");
    }

    const { playerId } = offer;
    this.#dropOffers(playerId, claim.now);
    this.#paired.set(pairing, { pairing, ownerId, playerId, name: null });
    return { ok: true, playerId };
  }

  /** An unknown pairing and someone else's look the same. */
  find(ownerId: PersonId, pairing: PairingId): Paired | null {
    const found = this.#paired.get(pairing);
    return found !== undefined && found.ownerId === ownerId ? { ...found } : null;
  }

  unpair(ownerId: PersonId, pairing: PairingId): Paired | null {
    const found = this.find(ownerId, pairing);
    if (found !== null) {
      this.#paired.delete(pairing);
    }
    return found;
  }

  name(ownerId: PersonId, pairing: PairingId, name: PlayerName | null): Outcome<"no-such-speaker"> {
    const found = this.find(ownerId, pairing);
    if (found === null) {
      return refuse("no-such-speaker");
    }
    this.#paired.set(pairing, { ...found, name });
    return { ok: true };
  }

  /** In the order they were paired. */
  ofOwner(ownerId: PersonId): readonly Paired[] {
    return Array.from(this.#paired.values())
      .filter((paired) => paired.ownerId === ownerId)
      .map((paired) => ({ ...paired }));
  }

  ofPlayer(playerId: PlayerId): Paired | null {
    for (const paired of this.#paired.values()) {
      if (paired.playerId === playerId) {
        return { ...paired };
      }
    }
    return null;
  }

  #activeOffer(code: Code, now: EpochMs): WaitingCode | null {
    const offer = this.#waiting.get(code);
    return offer !== undefined && offer.expiresAt > now ? offer : null;
  }

  #dropOffers(playerId: PlayerId, now: EpochMs): void {
    for (const [code, offer] of this.#waiting) {
      if (offer.playerId === playerId || offer.expiresAt <= now) {
        this.#waiting.delete(code);
      }
    }
  }
}
