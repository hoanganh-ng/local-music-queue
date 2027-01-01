/** Runs one job at a time. Of the jobs that arrive meanwhile, only the newest runs next. */
export class NewestOnly {
  #isBusy = false;
  #waiting: (() => Promise<void>) | null = null;

  run(job: () => Promise<void>): void {
    if (this.#isBusy) {
      this.#waiting = job;
      return;
    }
    this.#isBusy = true;
    void job().finally(() => {
      this.#isBusy = false;
      const next = this.#waiting;
      this.#waiting = null;
      if (next !== null) this.run(next);
    });
  }

  dropWaiting(): void {
    this.#waiting = null;
  }
}
