import type { EntryId } from "./ids.ts";

export type AutoQueueSnapshot = {
  readonly isEnabled: boolean;
  readonly isResting: boolean;
  readonly askedPick: EntryId | null;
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

  ask(id: EntryId): void {
    this.#snapshot = { ...this.#snapshot, askedPick: id };
  }

  forget(): void {
    this.#snapshot = { ...this.#snapshot, askedPick: null };
  }
}
