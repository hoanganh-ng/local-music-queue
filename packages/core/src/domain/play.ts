import type { EpochMs, PlayId } from "./ids.ts";
import { START_TIMEOUT_MS } from "./limits.ts";
import type { QueueEntry } from "./queue.ts";

export type PlaySnapshot = {
  readonly id: PlayId;
  readonly entry: QueueEntry;
  readonly startDeadline: EpochMs | null;
  readonly hasStarted: boolean;
  readonly isPaused: boolean;
  readonly positionSeconds: number;
  readonly measuredAt: EpochMs;
  readonly positionAtLoss?: number;
};

export class Play {
  #snapshot: PlaySnapshot;

  private constructor(snapshot: PlaySnapshot) {
    this.#snapshot = snapshot;
  }

  static request(id: PlayId, entry: QueueEntry, now: EpochMs): Play {
    return new Play({
      id,
      entry,
      startDeadline: now + START_TIMEOUT_MS,
      hasStarted: false,
      isPaused: false,
      positionSeconds: 0,
      measuredAt: now,
    });
  }

  static restore(snapshot: PlaySnapshot): Play {
    return new Play({ ...snapshot });
  }

  toSnapshot(): PlaySnapshot {
    return { ...this.#snapshot };
  }

  get id(): PlayId {
    return this.#snapshot.id;
  }

  get entry(): QueueEntry {
    return this.#snapshot.entry;
  }

  get isPaused(): boolean {
    return this.#snapshot.isPaused;
  }

  get startDeadline(): EpochMs | null {
    return this.#snapshot.startDeadline;
  }

  get hasStarted(): boolean {
    return this.#snapshot.hasStarted;
  }

  confirmStarted(now: EpochMs): void {
    if (this.startDeadline === null) {
      return;
    }
    this.#snapshot = { ...this.#snapshot, startDeadline: null, hasStarted: true, measuredAt: now };
  }

  rememberPositionAtLoss(now: EpochMs): void {
    this.#snapshot = { ...this.#snapshot, positionAtLoss: this.positionSeconds(now) };
  }

  renewRequest(now: EpochMs): void {
    const { positionAtLoss: _, ...snapshot } = this.#snapshot;
    const startDeadline = snapshot.startDeadline === null ? null : now + START_TIMEOUT_MS;
    this.#snapshot = { ...snapshot, startDeadline };
  }

  restart(now: EpochMs): void {
    const { positionAtLoss = this.positionSeconds(now), ...snapshot } = this.#snapshot;
    this.#snapshot = {
      ...snapshot,
      positionSeconds: positionAtLoss,
      measuredAt: now,
      startDeadline: now + START_TIMEOUT_MS,
    };
  }

  /** The same song from where it stopped, as if nobody had asked for it yet. */
  again(id: PlayId, now: EpochMs): Play {
    const play = Play.restore({ ...this.#snapshot, id });
    play.restart(now);
    play.resume(now);
    return play;
  }

  pause(now: EpochMs): void {
    if (this.isPaused) {
      return;
    }
    this.#snapshot = {
      ...this.#snapshot,
      isPaused: true,
      positionSeconds: this.positionSeconds(now),
      measuredAt: now,
    };
  }

  resume(now: EpochMs): void {
    if (!this.isPaused) {
      return;
    }
    this.#snapshot = { ...this.#snapshot, isPaused: false, measuredAt: now };
  }

  positionSeconds(now: EpochMs): number {
    const { positionSeconds, measuredAt } = this.#snapshot;
    if (this.isPaused || this.startDeadline !== null) {
      return this.#clampPosition(positionSeconds);
    }
    const elapsedSeconds = Math.max(0, now - measuredAt) / 1_000;
    return this.#clampPosition(positionSeconds + elapsedSeconds);
  }

  correctPosition(seconds: number, now: EpochMs): void {
    this.#snapshot = {
      ...this.#snapshot,
      positionSeconds: this.#clampPosition(seconds),
      measuredAt: now,
    };
  }

  #clampPosition(seconds: number): number {
    const { durationSeconds } = this.entry.song;
    return Math.max(0, Math.min(seconds, durationSeconds ?? Infinity));
  }
}
