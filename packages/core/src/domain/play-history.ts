import { AUTO_PICK_MAX_SECONDS, RECENT_SONGS_AVOIDED, SEED_POOL } from "./limits.ts";
import type { QueueEntry } from "./queue.ts";
import { type FoundVideo, type Song, toSong, type VideoId } from "./song.ts";

export type PlayHistorySnapshot = {
  readonly recent: readonly VideoId[];
  readonly rejected: readonly VideoId[];
  readonly seeds: readonly VideoId[];
  readonly nextSeedIndex: number;
};

export class PlayHistory {
  readonly #recent: VideoId[];
  readonly #rejected: Set<VideoId>;
  readonly #seeds: VideoId[];
  #nextSeedIndex: number;

  private constructor(snapshot: PlayHistorySnapshot) {
    this.#recent = [...snapshot.recent];
    this.#rejected = new Set(snapshot.rejected);
    this.#seeds = [...snapshot.seeds];
    this.#nextSeedIndex = snapshot.nextSeedIndex;
  }

  static empty(): PlayHistory {
    return new PlayHistory({ recent: [], rejected: [], seeds: [], nextSeedIndex: 0 });
  }

  static restore(s: PlayHistorySnapshot): PlayHistory {
    return new PlayHistory(s);
  }

  toSnapshot(): PlayHistorySnapshot {
    return {
      recent: [...this.#recent],
      rejected: [...this.#rejected],
      seeds: [...this.#seeds],
      nextSeedIndex: this.#nextSeedIndex,
    };
  }

  recordStarted(entry: QueueEntry): void {
    const id = entry.song.videoId;
    this.#recent.push(id);
    if (this.#recent.length > RECENT_SONGS_AVOIDED) {
      this.#recent.shift();
    }

    if (entry.addedBy === "auto" || this.#rejected.has(id)) {
      return;
    }
    this.#removeSeedAt(this.#seeds.indexOf(id));
    this.#seeds.push(id);
    if (this.#seeds.length > SEED_POOL) {
      this.#removeSeedAt(0);
    }
  }

  recordRejected(id: VideoId): void {
    this.#rejected.add(id);
    this.#removeSeedAt(this.#seeds.indexOf(id));
  }

  avoids(id: VideoId): boolean {
    return this.#rejected.has(id) || this.#recent.includes(id);
  }

  get hasSeed(): boolean {
    return this.#seeds.length > 0;
  }

  takeSeed(tried: readonly VideoId[]): VideoId | null {
    const count = this.#seeds.length;
    for (let step = 0; step < count; step++) {
      const index = (this.#nextSeedIndex + step) % count;
      const seed = this.#seeds[index];
      if (seed !== undefined && !tried.includes(seed)) {
        this.#nextSeedIndex = (index + 1) % count;
        return seed;
      }
    }
    return null;
  }

  #removeSeedAt(index: number): void {
    if (index < 0) {
      return;
    }
    this.#seeds.splice(index, 1);
    if (index < this.#nextSeedIndex) {
      this.#nextSeedIndex--;
    }
    if (this.#nextSeedIndex === this.#seeds.length) {
      this.#nextSeedIndex = 0;
    }
  }
}

export function chooseAutoPick(
  candidates: readonly FoundVideo[],
  history: PlayHistory,
  current: VideoId | null,
): Song | null {
  for (const candidate of candidates) {
    const { videoId, durationSeconds } = candidate;
    if (
      videoId === current ||
      history.avoids(videoId) ||
      durationSeconds === null ||
      durationSeconds > AUTO_PICK_MAX_SECONDS
    ) {
      continue;
    }
    const result = toSong(candidate);
    if (result.ok) {
      return result.song;
    }
  }
  return null;
}
