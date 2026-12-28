import type { AttemptKey, EpochMs } from "./ids.ts";
import { ATTEMPT_WINDOW_MS } from "./limits.ts";

export type AttemptLimitSnapshot = {
  readonly failures: readonly (readonly [AttemptKey, readonly EpochMs[]])[];
};

export class AttemptLimit {
  readonly #max: number;
  readonly #failures: Map<AttemptKey, EpochMs[]>;

  private constructor(max: number, snapshot: AttemptLimitSnapshot) {
    this.#max = max;
    this.#failures = new Map(snapshot.failures.map(([key, times]) => [key, [...times]]));
  }

  static empty(max: number): AttemptLimit {
    return new AttemptLimit(max, { failures: [] });
  }

  static restore(max: number, s: AttemptLimitSnapshot): AttemptLimit {
    return new AttemptLimit(max, s);
  }

  toSnapshot(): AttemptLimitSnapshot {
    return {
      failures: Array.from(this.#failures, ([key, times]) => [key, [...times]]),
    };
  }

  isBlocked(key: AttemptKey, now: EpochMs): boolean {
    const cutoff = now - ATTEMPT_WINDOW_MS;
    const failures = this.#failures.get(key) ?? [];
    return failures.filter((time) => time > cutoff).length >= this.#max;
  }

  recordFailure(key: AttemptKey, now: EpochMs): void {
    const cutoff = now - ATTEMPT_WINDOW_MS;
    for (const [failedKey, times] of this.#failures) {
      const recent = times.filter((time) => time > cutoff);
      if (recent.length === 0) {
        this.#failures.delete(failedKey);
      } else {
        this.#failures.set(failedKey, recent);
      }
    }

    const failures = this.#failures.get(key) ?? [];
    failures.push(now);
    this.#failures.set(key, failures);
  }
}
