import type { EpochMs, PlayId } from "./ids.ts";
import { FAILURES_BEFORE_PAUSE } from "./limits.ts";
import { type Outcome, refuse } from "./outcome.ts";
import { Play, type PlaySnapshot } from "./play.ts";
import { PlayHistory, type PlayHistorySnapshot } from "./play-history.ts";
import { Queue, type QueueEntry, type QueueSnapshot } from "./queue.ts";

export type PauseReason = "owner" | "failures";

export type PlaybackSnapshot = {
  readonly queue: QueueSnapshot;
  readonly history: PlayHistorySnapshot;
  readonly current: PlaySnapshot | null;
  readonly pausedBecause: PauseReason | null;
  readonly failuresInARow: number;
};

export class Playback {
  readonly queue: Queue;
  readonly history: PlayHistory;
  #current: Play | null = null;
  #pausedBecause: PauseReason | null = null;
  #failuresInARow = 0;

  private constructor(queue: Queue, history: PlayHistory) {
    this.queue = queue;
    this.history = history;
  }

  static empty(): Playback {
    return new Playback(Queue.empty(), PlayHistory.empty());
  }

  static restore(s: PlaybackSnapshot): Playback {
    const playback = new Playback(Queue.restore(s.queue), PlayHistory.restore(s.history));
    playback.#current = s.current === null ? null : Play.restore(s.current);
    playback.#pausedBecause = s.pausedBecause;
    playback.#failuresInARow = s.failuresInARow;
    return playback;
  }

  toSnapshot(): PlaybackSnapshot {
    return {
      queue: this.queue.toSnapshot(),
      history: this.history.toSnapshot(),
      current: this.#current?.toSnapshot() ?? null,
      pausedBecause: this.#pausedBecause,
      failuresInARow: this.#failuresInARow,
    };
  }

  get current(): Play | null {
    return this.#current;
  }

  get pausedBecause(): PauseReason | null {
    return this.#pausedBecause;
  }

  startNext(id: PlayId, now: EpochMs): Play | null {
    if (this.#current !== null || this.#pausedBecause !== null) {
      return null;
    }
    const entry = this.queue.takeNext();
    if (entry === null) {
      return null;
    }
    this.#current = Play.request(id, entry, now);
    return this.#current;
  }

  confirmStarted(id: PlayId, now: EpochMs): Outcome<"stale-play"> {
    const play = this.#current;
    if (play?.id !== id || play.startDeadline === null) {
      return refuse("stale-play");
    }
    if (!play.hasStarted) this.history.recordStarted(play.entry);
    play.confirmStarted(now);
    this.#failuresInARow = 0;
    return { ok: true };
  }

  playerReturned(stillPlaying: PlayId | null, now: EpochMs): void {
    const play = this.#current;
    if (play === null) return;
    if (play.id !== stillPlaying) play.restart(now);
    else play.renewRequest(now);
  }

  /** A person's pause ends with the sleep. One after failures stays until someone resumes. */
  wakeUp(id: PlayId, now: EpochMs): void {
    if (this.#pausedBecause === "owner") this.resume(now);
    this.#current = this.#current?.again(id, now) ?? null;
  }

  finish(
    id: PlayId,
    how: "ended" | "skipped" | "failed",
  ): Outcome<"stale-play", { readonly entry: QueueEntry; readonly pausedAfterFailures: boolean }> {
    const play = this.#current;
    if (play?.id !== id) {
      return refuse("stale-play");
    }
    const { entry } = play;
    this.#current = null;
    if (how !== "ended") {
      this.history.recordRejected(entry.song.videoId);
    }
    if (how === "failed") {
      this.#failuresInARow++;
    }
    const pausedAfterFailures = how === "failed" && this.#failuresInARow >= FAILURES_BEFORE_PAUSE;
    if (pausedAfterFailures) {
      this.#pausedBecause = "failures";
    }
    return { ok: true, entry, pausedAfterFailures };
  }

  pause(now: EpochMs): Outcome<"already-paused"> {
    if (this.#pausedBecause !== null) {
      return refuse("already-paused");
    }
    this.#pausedBecause = "owner";
    this.#current?.pause(now);
    return { ok: true };
  }

  resume(now: EpochMs): Outcome<"not-paused"> {
    if (this.#pausedBecause === null) {
      return refuse("not-paused");
    }
    this.#pausedBecause = null;
    this.#failuresInARow = 0;
    this.#current?.resume(now);
    return { ok: true };
  }
}
