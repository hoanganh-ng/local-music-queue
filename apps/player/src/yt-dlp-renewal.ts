import { readFile, rename, stat, utimes } from "node:fs/promises";
import { basename } from "node:path";
import {
  beside,
  downloadBinary,
  downloadSums,
  matchesChecksum,
  putCopy,
  removeCopy,
} from "./yt-dlp-install.ts";

const DAY_MS = 24 * 60 * 60 * 1_000;
const HOUR_MS = 60 * 60 * 1_000;
const WAIT_MS = 10_000;
const RENEWED = "Renewed yt-dlp.";
const FAILED = "Could not renew yt-dlp. Going on with the one that is here.";

export class YtDlpRenewal {
  readonly #deps: {
    path: string;
    fetch: typeof globalThis.fetch;
    now: () => number;
    runs: (path: string) => Promise<boolean>;
    print?: (text: string) => void;
    later?: (ms: number, run: () => void) => () => void;
  };
  #lastAttempt: number | null = null;
  #running: Promise<void> | null = null;

  constructor(deps: {
    path: string;
    fetch: typeof globalThis.fetch;
    now: () => number;
    runs: (path: string) => Promise<boolean>;
    print?: (text: string) => void;
    later?: (ms: number, run: () => void) => () => void;
  }) {
    this.#deps = deps;
  }

  async renewIfOld(): Promise<void> {
    if (!(await this.#olderThanADay())) return;
    await this.#attempt();
  }

  async withRenewal<T>(find: () => Promise<T | null>): Promise<T | null> {
    const first = await find();
    if (first !== null) return first;
    await this.afterFailure();
    return find();
  }

  afterFailure(): Promise<void> {
    return this.#waitAtMost(this.#attempt());
  }

  async #olderThanADay(): Promise<boolean> {
    try {
      return this.#deps.now() - (await stat(this.#deps.path)).mtimeMs >= DAY_MS;
    } catch {
      return false;
    }
  }

  async #attempt(): Promise<void> {
    if (this.#running !== null) {
      await this.#running;
      return;
    }
    if (this.#lastAttempt !== null && this.#deps.now() - this.#lastAttempt < HOUR_MS) return;
    this.#lastAttempt = this.#deps.now();
    const run = this.#renew()
      .catch(() => {
        this.#say(FAILED);
      })
      .finally(() => {
        this.#running = null;
      });
    this.#running = run;
    await run;
  }

  async #waitAtMost(work: Promise<void>): Promise<void> {
    await new Promise<void>((resolve) => {
      const cancel = this.#later(WAIT_MS, resolve);
      void work.then(
        () => {
          cancel();
          resolve();
        },
        () => {
          cancel();
          resolve();
        },
      );
    });
  }

  async #renew(): Promise<void> {
    const next = beside(this.#deps.path);
    try {
      const sums = await downloadSums(this.#deps.fetch);
      if (await this.#isNewest(sums)) {
        await this.#markNewest();
        return;
      }
      await this.#replace(sums, next);
      this.#say(RENEWED);
    } catch {
      await removeCopy(next);
      this.#say(FAILED);
    }
  }

  async #isNewest(sums: string): Promise<boolean> {
    const body = await readFile(this.#deps.path);
    return matchesChecksum(body, sums, basename(this.#deps.path));
  }

  async #markNewest(): Promise<void> {
    const at = new Date(this.#deps.now());
    await utimes(this.#deps.path, at, at);
  }

  async #replace(sums: string, next: string): Promise<void> {
    const name = basename(this.#deps.path);
    const body = await downloadBinary(this.#deps.fetch, name);
    if (!matchesChecksum(body, sums, name)) {
      throw new Error("The yt-dlp download did not match its published checksum.");
    }
    await putCopy(next, body);
    // The old file stays until this copy has started, so a search already running keeps it.
    if (!(await this.#deps.runs(next))) {
      throw new Error("The new yt-dlp copy did not run.");
    }
    await rename(next, this.#deps.path);
  }

  #later(ms: number, run: () => void): () => void {
    if (this.#deps.later !== undefined) return this.#deps.later(ms, run);
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  }

  #say(text: string): void {
    this.#deps.print?.(text);
  }
}
