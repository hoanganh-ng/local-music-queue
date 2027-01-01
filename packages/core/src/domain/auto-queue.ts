import type { EntryId } from "./ids.ts";
import type { VideoId } from "./song.ts";

export type AutoQueueSnapshot = {
  readonly isEnabled: boolean;
  readonly isResting: boolean;
  readonly askedPick: EntryId | null;
  readonly triedSeeds?: readonly VideoId[];
};

export class AutoQueue {
  #snapshot: AutoQueueSnapshot;

  private constructor(snapshot: AutoQueueSnapshot) {
    this.#snapshot = snapshot;
  }

  static initial(): AutoQueue {
    return new AutoQueue({ isEnabled: true, isResting: false, askedPick: null });
  }

  static restore(snapshot: AutoQueueSnapshot): AutoQueue {
    return new AutoQueue({ ...snapshot });
  }

  toSnapshot(): AutoQueueSnapshot {
    return { ...this.#snapshot };
  }

  get isAwake(): boolean {
    return this.#snapshot.isEnabled && !this.#snapshot.isResting;
  }

  get askedPick(): EntryId | null {
    return this.#snapshot.askedPick;
  }

  get triedSeeds(): readonly VideoId[] {
    // Rooms saved before this list treat a missing value as none tried yet.
    return this.#snapshot.triedSeeds ?? [];
  }

  accepts(id: EntryId): boolean {
    return this.isAwake && this.askedPick === id;
  }

  switch(isEnabled: boolean): boolean {
    if (this.#snapshot.isEnabled === isEnabled) return false;
    this.#snapshot = { ...this.#snapshot, isEnabled };
    return true;
  }

  rest(): void {
    this.#snapshot = { ...this.#snapshot, isResting: true };
  }

  wake(): boolean {
    if (!this.#snapshot.isResting) return false;
    this.#snapshot = { ...this.#snapshot, isResting: false };
    return true;
  }

  ask(id: EntryId, seed: VideoId): void {
    this.#snapshot = {
      ...this.#snapshot,
      askedPick: id,
      triedSeeds: [...this.triedSeeds, seed],
    };
  }

  forget(): void {
    this.#snapshot = { ...this.#snapshot, askedPick: null };
  }

  /** A person's song or an accepted pick lets every seed be asked again. */
  settle(): void {
    this.#snapshot = {
      isEnabled: this.#snapshot.isEnabled,
      isResting: this.#snapshot.isResting,
      askedPick: null,
    };
  }

  failPick(id: EntryId, isAway = false): void {
    if (this.askedPick !== id) return;
    const tried = this.triedSeeds;
    this.forget();
    // Off, resting or the speaker away is not a failure, so that seed may be asked again.
    if (!this.isAwake || isAway) this.#rememberTried(tried.slice(0, -1));
  }

  /** When the speaker comes back, every seed may be tried again. */
  forgetTried(): void {
    this.#rememberTried([]);
  }

  #rememberTried(triedSeeds: readonly VideoId[]): void {
    if (triedSeeds.length === 0) {
      const { isEnabled, isResting, askedPick } = this.#snapshot;
      this.#snapshot = { isEnabled, isResting, askedPick };
      return;
    }
    this.#snapshot = { ...this.#snapshot, triedSeeds };
  }
}
