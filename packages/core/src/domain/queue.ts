import type { EntryId, PersonId } from "./ids.ts";
import { MAX_WAITING_PER_PERSON } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";
import type { Song } from "./song.ts";

export type QueueEntry = {
  readonly id: EntryId;
  readonly song: Song;
  readonly addedBy: PersonId | "auto";
};

export type QueueSnapshot = { readonly entries: readonly QueueEntry[] };

/** Whether the person may add another song. */
export function hasFreeSlot({ entries }: QueueSnapshot, person: PersonId): boolean {
  const own = entries.filter((entry) => entry.addedBy === person);
  return own.length < MAX_WAITING_PER_PERSON;
}

export class Queue {
  readonly #entries: QueueEntry[];

  private constructor(entries: QueueEntry[]) {
    this.#entries = entries;
  }

  static empty(): Queue {
    return new Queue([]);
  }

  static restore(snapshot: QueueSnapshot): Queue {
    return new Queue([...snapshot.entries]);
  }

  toSnapshot(): QueueSnapshot {
    return { entries: this.entries };
  }

  get entries(): readonly QueueEntry[] {
    return [...this.#entries];
  }

  get hasPersonSong(): boolean {
    return this.#entries.some((entry) => entry.addedBy !== "auto");
  }

  get autoPick(): QueueEntry | null {
    return this.#entries.find((entry) => entry.addedBy === "auto") ?? null;
  }

  find(id: EntryId): QueueEntry | null {
    return this.#entries.find((entry) => entry.id === id) ?? null;
  }

  add(entry: {
    id: EntryId;
    song: Song;
    addedBy: PersonId;
  }): Outcome<"limit-reached" | "already-waiting"> {
    if (!hasFreeSlot(this, entry.addedBy)) {
      return refuse("limit-reached");
    }
    const alreadyWaiting = this.#entries.some(
      (waiting) => waiting.addedBy !== "auto" && waiting.song.videoId === entry.song.videoId,
    );
    if (alreadyWaiting) {
      return refuse("already-waiting");
    }

    this.dropAutoPick();
    this.#entries.push({ ...entry });
    return { ok: true };
  }

  offerAutoPick(id: EntryId, song: Song): Outcome<"not-needed"> {
    if (this.#entries.length > 0) {
      return refuse("not-needed");
    }
    this.#entries.push({ id, song, addedBy: "auto" });
    return { ok: true };
  }

  dropAutoPick(): void {
    const index = this.#entries.findIndex((entry) => entry.addedBy === "auto");
    if (index >= 0) {
      this.#entries.splice(index, 1);
    }
  }

  remove(id: EntryId): Outcome<"not-waiting", { readonly entry: QueueEntry }> {
    const index = this.#entries.findIndex((entry) => entry.id === id);
    const entry = this.#entries[index];
    if (entry === undefined) {
      return refuse("not-waiting");
    }
    this.#entries.splice(index, 1);
    return { ok: true, entry };
  }

  move(id: EntryId, toIndex: number): Outcome<"not-waiting" | "auto-pick"> {
    const index = this.#entries.findIndex((entry) => entry.id === id);
    const entry = this.#entries[index];
    if (entry === undefined) {
      return refuse("not-waiting");
    }
    if (entry.addedBy === "auto") {
      return refuse("auto-pick");
    }
    this.#entries.splice(index, 1);
    this.#entries.splice(Math.max(0, toIndex), 0, entry);
    return { ok: true };
  }

  takeNext(): QueueEntry | null {
    return this.#entries.shift() ?? null;
  }
}
