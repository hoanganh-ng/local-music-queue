import type { EpochMs, PersonId, PlayId } from "./ids.ts";
import { VOTE_GUESTS_PER_SKIP, VOTE_LENGTH_MS, VOTE_MINIMUM_SKIPS } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";

export type Choice = "skip" | "keep";
export type VoteTotals = { readonly skip: number; readonly keep: number };
export type SkipVoteSnapshot = {
  readonly playId: PlayId;
  readonly closesAt: EpochMs;
  readonly guests: readonly PersonId[];
  readonly choices: readonly (readonly [PersonId, Choice])[];
};

export class SkipVote {
  readonly #playId: PlayId;
  readonly #closesAt: EpochMs;
  readonly #guests: Set<PersonId>;
  readonly #choices: Map<PersonId, Choice>;

  private constructor(snapshot: SkipVoteSnapshot) {
    this.#playId = snapshot.playId;
    this.#closesAt = snapshot.closesAt;
    this.#guests = new Set(snapshot.guests);
    this.#choices = new Map(snapshot.choices);
  }

  static open(vote: {
    playId: PlayId;
    openedBy: PersonId;
    guests: readonly PersonId[];
    now: EpochMs;
  }): SkipVote {
    return new SkipVote({
      playId: vote.playId,
      closesAt: vote.now + VOTE_LENGTH_MS,
      guests: [...vote.guests, vote.openedBy],
      choices: [[vote.openedBy, "skip"]],
    });
  }

  static restore(s: SkipVoteSnapshot): SkipVote {
    return new SkipVote(s);
  }

  toSnapshot(): SkipVoteSnapshot {
    return {
      playId: this.#playId,
      closesAt: this.#closesAt,
      guests: [...this.#guests],
      choices: [...this.#choices],
    };
  }

  get playId(): PlayId {
    return this.#playId;
  }

  get closesAt(): EpochMs {
    return this.#closesAt;
  }

  get totals(): VoteTotals {
    let skip = 0;
    for (const choice of this.#choices.values()) {
      if (choice === "skip") {
        skip++;
      }
    }
    return { skip, keep: this.#choices.size - skip };
  }

  get skipsNeeded(): number {
    return skipsNeeded(this.#guests.size);
  }

  countGuest(id: PersonId, now: EpochMs): void {
    if (this.result(now) === "open") {
      this.#guests.add(id);
    }
  }

  choiceOf(id: PersonId): Choice | null {
    return this.#choices.get(id) ?? null;
  }

  cast(id: PersonId, choice: Choice, now: EpochMs): Outcome<"vote-closed"> {
    if (this.result(now) !== "open") {
      return refuse("vote-closed");
    }
    this.#guests.add(id);
    this.#choices.set(id, choice);
    return { ok: true };
  }

  result(now: EpochMs): "open" | Choice {
    const { skip, keep } = this.totals;
    const guestCount = this.#guests.size;
    const enoughSkips = skip >= skipsNeeded(guestCount);
    if (enoughSkips && skip > guestCount / 2) {
      return "skip";
    }
    if (now < this.#closesAt) {
      return "open";
    }
    return enoughSkips && skip > keep ? "skip" : "keep";
  }
}

export function skipsNeeded(guestCount: number): number {
  return Math.max(VOTE_MINIMUM_SKIPS, Math.ceil(guestCount / VOTE_GUESTS_PER_SKIP));
}
