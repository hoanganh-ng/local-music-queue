import type { Code } from "./code.ts";
import type { EpochMs, PersonId, PlayerId } from "./ids.ts";
import { PAIRING_CODE_LIFETIME_MS } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";

type WaitingCode = {
  readonly code: Code;
  readonly playerId: PlayerId;
  readonly expiresAt: EpochMs;
};

export type PairingsSnapshot = {
  readonly waiting: readonly WaitingCode[];
  readonly paired: readonly (readonly [PersonId, PlayerId])[];
};

export class Pairings {
  readonly #waiting: Map<Code, WaitingCode>;
  readonly #paired: Map<PersonId, PlayerId>;

  private constructor(snapshot: PairingsSnapshot) {
    this.#waiting = new Map(snapshot.waiting.map((offer) => [offer.code, { ...offer }]));
    this.#paired = new Map(snapshot.paired);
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
      paired: [...this.#paired],
    };
  }

  offerCode(
    playerId: PlayerId,
    code: Code,
    now: EpochMs,
  ): Outcome<"already-paired" | "code-taken", { readonly expiresAt: EpochMs }> {
    if (this.ownerOf(playerId) !== null) {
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
    replace: boolean;
    now: EpochMs;
  }): Outcome<
    "wrong-code" | "has-player",
    { readonly playerId: PlayerId; readonly replaced: PlayerId | null }
  > {
    const offer = this.#activeOffer(claim.code, claim.now);
    if (offer === null) {
      return refuse("wrong-code");
    }
    const replaced = this.playerOf(claim.by);
    if (replaced !== null && !claim.replace) {
      return refuse("has-player");
    }

    this.#dropOffers(offer.playerId, claim.now);
    this.#paired.set(claim.by, offer.playerId);
    return { ok: true, playerId: offer.playerId, replaced };
  }

  unpair(ownerId: PersonId): PlayerId | null {
    const player = this.playerOf(ownerId);
    this.#paired.delete(ownerId);
    return player;
  }

  playerOf(ownerId: PersonId): PlayerId | null {
    return this.#paired.get(ownerId) ?? null;
  }

  ownerOf(playerId: PlayerId): PersonId | null {
    for (const [ownerId, pairedPlayer] of this.#paired) {
      if (pairedPlayer === playerId) {
        return ownerId;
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
