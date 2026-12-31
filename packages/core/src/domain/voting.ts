import type { EpochMs, PersonId, PlayId } from "./ids.ts";
import { VOTE_COOLDOWN_MS, VOTE_MINIMUM_SKIPS } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";
import { type Choice, SkipVote, type SkipVoteSnapshot, type VoteTotals } from "./skip-vote.ts";

export type VotingSnapshot = {
  readonly current: SkipVoteSnapshot | null;
  readonly keptPlayId: PlayId | null;
  readonly keptTotals?: VoteTotals | null;
  readonly openedAt: readonly (readonly [PersonId, EpochMs])[];
};

export class Voting {
  #current: SkipVote | null;
  #keptPlayId: PlayId | null;
  #keptTotals: VoteTotals | null;
  readonly #openedAt: Map<PersonId, EpochMs>;

  private constructor(snapshot: VotingSnapshot) {
    this.#current = snapshot.current === null ? null : SkipVote.restore(snapshot.current);
    this.#keptPlayId = snapshot.keptPlayId;
    // Older rooms saved the kept play without its totals.
    this.#keptTotals = snapshot.keptTotals ?? null;
    this.#openedAt = new Map(snapshot.openedAt);
  }

  static empty(): Voting {
    return new Voting({ current: null, keptPlayId: null, keptTotals: null, openedAt: [] });
  }

  static restore(s: VotingSnapshot): Voting {
    return new Voting(s);
  }

  toSnapshot(): VotingSnapshot {
    return {
      current: this.#current?.toSnapshot() ?? null,
      keptPlayId: this.#keptPlayId,
      keptTotals: this.#keptTotals,
      openedAt: [...this.#openedAt],
    };
  }

  get current(): SkipVote | null {
    return this.#current;
  }

  keptTotals(playId: PlayId): VoteTotals | null {
    return playId === this.#keptPlayId ? this.#keptTotals : null;
  }

  open(vote: {
    playId: PlayId;
    openedBy: PersonId;
    guests: readonly PersonId[];
    now: EpochMs;
  }): Outcome<"vote-running" | "already-kept" | "too-few-guests" | "opened-recently"> {
    if (this.#current !== null) {
      return refuse("vote-running");
    }
    if (vote.playId === this.#keptPlayId) {
      return refuse("already-kept");
    }
    const guests = new Set([...vote.guests, vote.openedBy]);
    if (guests.size < VOTE_MINIMUM_SKIPS) {
      return refuse("too-few-guests");
    }
    const cutoff = vote.now - VOTE_COOLDOWN_MS;
    const lastOpened = this.#openedAt.get(vote.openedBy);
    if (lastOpened !== undefined && lastOpened > cutoff) {
      return refuse("opened-recently");
    }

    for (const [id, openedAt] of this.#openedAt) {
      if (openedAt <= cutoff) {
        this.#openedAt.delete(id);
      }
    }
    this.#openedAt.set(vote.openedBy, vote.now);
    this.#current = SkipVote.open(vote);
    return { ok: true };
  }

  settle(
    now: EpochMs,
  ): { readonly result: Choice; readonly playId: PlayId; readonly totals: VoteTotals } | null {
    const vote = this.#current;
    if (vote === null) {
      return null;
    }
    const result = vote.result(now);
    if (result === "open") {
      return null;
    }
    if (result === "keep") {
      this.#keptPlayId = vote.playId;
      this.#keptTotals = vote.totals;
    }
    this.#current = null;
    return { result, playId: vote.playId, totals: vote.totals };
  }

  cancel(): void {
    this.#current = null;
  }
}
