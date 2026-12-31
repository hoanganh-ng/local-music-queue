/** Time and timers the tests move by hand, so nothing waits for real minutes. */
export class Clock {
  nowMs = 0;
  readonly #timers: { at: number; run: () => void; cancelled: boolean }[] = [];

  now = (): number => this.nowMs;

  later = (ms: number, run: () => void): (() => void) => {
    const timer = { at: this.nowMs + ms, run, cancelled: false };
    this.#timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  };

  /** How long until the soonest timer. */
  get nextIn(): number {
    const pending = this.#timers.filter((timer) => !timer.cancelled);
    return Math.min(...pending.map((timer) => timer.at)) - this.nowMs;
  }

  advance(ms: number): void {
    const until = this.nowMs + ms;
    for (;;) {
      const next = this.#timers
        .filter((timer) => !timer.cancelled && timer.at <= until)
        .sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      next.cancelled = true;
      this.nowMs = next.at;
      next.run();
    }
    this.nowMs = until;
  }
}
