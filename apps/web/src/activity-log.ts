import type { LOG_ENTRIES_KEPT } from "@lmq/core/domain/limits.ts";
import type { LogLine } from "@lmq/protocol/log-line.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";
import { isByAnother } from "./log-words.ts";

// The page may only import types from core. This type makes any other number than the room's an error.
const linesKept: typeof LOG_ENTRIES_KEPT = 500;

type List = Extract<ToPage, { type: "activity" }>;

export type Activity = {
  readonly lines: readonly LogLine[]; // oldest first
  readonly hasOlder: boolean; // and this connection can be asked for them
  readonly isAsking: boolean;
};

const empty: Activity = { lines: [], hasOlder: false, isAsking: false };

/** What the page knows of the room's log. The same object stands until something changes. */
export class ActivityLog {
  #state: Activity = empty;
  #askedBefore: number | null = null;
  #listedUpTo: number | null = null;
  #byAnother = 0;
  #hasOlder = false;
  // A cloud from before this list has none, and closes on being asked for older lines.
  #isListed = false;

  get state(): Activity {
    return this.#state;
  }

  /** The newest line of the first list, which is what was there when the page opened. */
  get listedUpTo(): number | null {
    return this.#listedUpTo;
  }

  /** The newest line by another person that was ever heard, whether it is still kept or not. */
  get byAnother(): number {
    return this.#byAnother;
  }

  /** Lines told as they happen. */
  add(lines: readonly LogLine[]): void {
    this.#keep(lines, this.#state.lines, this.#hasOlder);
  }

  hear({ before, lines, hasOlder }: List): void {
    if (before !== null) this.#hearOlder(before, lines, hasOlder);
    else {
      this.#isListed = true;
      this.#hearNewest(lines, hasOlder);
    }
  }

  /** The cursor to ask for lines before, or null if there is nothing to ask. */
  askOlder(): number | null {
    const oldest = this.#state.lines[0]?.cursor;
    if (oldest === undefined || !this.#state.hasOlder || this.#askedBefore !== null) return null;
    this.#askedBefore = oldest;
    this.#state = { ...this.#state, isAsking: true };
    return oldest;
  }

  /**
   * No answer comes on another connection, and the question is not repeated. Nor is it known
   * that the next one can be asked at all.
   */
  disconnected(): void {
    this.#isListed = false;
    this.#askedBefore = null;
    this.#state = { ...this.#state, hasOlder: false, isAsking: false };
  }

  /** The lines were one person's view of the room. */
  clear(): void {
    this.#state = empty;
    this.#askedBefore = null;
    this.#listedUpTo = null;
    this.#byAnother = 0;
    this.#hasOlder = false;
    this.#isListed = false;
  }

  /** The first list of a connection. */
  #hearNewest(newestFirst: readonly LogLine[], hasOlder: boolean): void {
    const oldest = newestFirst.at(-1)?.cursor;
    const newest = newestFirst[0]?.cursor;
    if (oldest === undefined || newest === undefined) {
      this.#listedUpTo ??= 0;
      this.#keep([], this.#state.lines, this.#hasOlder);
      return;
    }
    const { lines } = this.#state;
    // Without the line just before the list, some are missing between it and what came earlier.
    const isJoined = lines.some((line) => line.cursor === oldest - 1);
    const kept = isJoined ? lines : lines.filter((line) => line.cursor >= oldest);
    const isKnown = isJoined && this.#listedUpTo !== null;
    this.#listedUpTo ??= newest;
    this.#keep(newestFirst, kept, isKnown ? this.#hasOlder : hasOlder);
  }

  #hearOlder(before: number, older: readonly LogLine[], hasOlder: boolean): void {
    if (before === this.#askedBefore) {
      this.#askedBefore = null;
      this.#state = { ...this.#state, isAsking: false };
    }
    // Only what continues upwards from the oldest line here.
    if (before === this.#state.lines[0]?.cursor) this.#keep(older, this.#state.lines, hasOlder);
  }

  /** Each cursor once, and the newest of them. A room keeps no more, so then none are older. */
  #keep(more: readonly LogLine[], lines: readonly LogLine[], hasOlder: boolean): void {
    for (const line of more) {
      if (isByAnother(line)) this.#byAnother = Math.max(this.#byAnother, line.cursor);
    }
    const byCursor = new Map([...lines, ...more].map((line) => [line.cursor, line]));
    const joined = [...byCursor.values()].sort((one, other) => one.cursor - other.cursor);
    this.#hasOlder = hasOlder && joined.length < linesKept;
    this.#state = {
      lines: joined.slice(-linesKept),
      hasOlder: this.#hasOlder && this.#isListed,
      isAsking: this.#state.isAsking,
    };
  }
}
