import type { LOOKUP_TIMEOUT_MS } from "@lmq/core/domain/limits.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import { FromPage } from "@lmq/protocol/from-page.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";

// The page may only import types from core. This type makes any other number than the room's an error.
const lookupTimeoutMs: typeof LOOKUP_TIMEOUT_MS = 15_000;

type Videos = Extract<ToPage, { type: "results" }>["videos"];

/** The lookup this page asked for last. Its ID is the command of its ask-link. */
export type Lookup =
  | { readonly status: "asking"; readonly command: string }
  | { readonly status: "found"; readonly command: string; readonly videos: Videos }
  | {
      readonly status: "failed";
      readonly command: string;
      readonly reason: "timed-out" | "player-failed";
    }
  | null;

type Deps = {
  later: (ms: number, run: () => void) => () => void;
  now: () => number;
  changed: () => void;
};
type Heard = Extract<ToPage, { type: "answer" | "results" | "lookup-failed" }>;

/** What this page asked for and has had no answer to. It outlives a lost connection. */
export class PageActions {
  readonly #deps: Deps;
  #pending: FromPage[] = [];
  #lookup: Lookup = null;
  #refused: string | null = null;
  #due = 0;
  #cancelTimeout: (() => void) | null = null;

  constructor(deps: Deps) {
    this.#deps = deps;
  }

  get pending(): readonly FromPage[] {
    return this.#pending;
  }

  get unanswered(): readonly FromPage["type"][] {
    return this.#pending.map((message) => message.type);
  }

  get lookup(): Lookup {
    return this.#lookup;
  }

  get refused(): string | null {
    return this.#refused;
  }

  /** Answers the message to send, or null if there is nothing to send. */
  ask(link: string): FromPage | null {
    if (this.unanswered.includes("ask-link")) return null;
    const command = crypto.randomUUID();
    const message = this.#start({ type: "ask-link", command, link: link.trim() }, "link-too-long");
    if (message === null) return null;
    this.#stopTimeout();
    this.#lookup = { status: "asking", command };
    this.#due = this.#deps.now() + lookupTimeoutMs;
    this.#cancelTimeout = this.#deps.later(lookupTimeoutMs, () => this.#timeOut());
    return message;
  }

  add(videoId: string): FromPage | null {
    if (this.#lookup?.status !== "found" || this.unanswered.includes("add-song")) return null;
    const lookup = this.#lookup.command;
    const command = crypto.randomUUID();
    return this.#start({ type: "add-song", command, lookup, videoId }, "search-again");
  }

  end(): FromPage | null {
    if (this.unanswered.includes("end-room")) return null;
    return this.#start({ type: "end-room", command: crypto.randomUUID() }, "forbidden");
  }

  hear(message: Heard): void {
    if (message.type === "answer") this.#answered(message.command, message.refused);
    // Another tab's lookup, or one this page has given up on.
    else if (this.#lookup?.command !== message.lookup || this.#lookup.status === "failed") return;
    else {
      this.#stopTimeout();
      const command = message.lookup;
      this.#lookup =
        message.type === "results"
          ? { status: "found", command, videos: message.videos }
          : { status: "failed", command, reason: message.reason };
    }
    this.#deps.changed();
  }

  /** Timers stand still while a computer sleeps, so the time is checked too. */
  expire(): void {
    if (this.#lookup?.status === "asking" && this.#deps.now() >= this.#due) this.#timeOut();
  }

  drop(): void {
    this.#stopTimeout();
    this.#pending = [];
    this.#lookup = null;
    this.#refused = null;
  }

  /** A message the room cannot accept closes the connection, so it is checked here first. */
  #start(message: FromPage, otherwise: string): FromPage | null {
    const isAcceptable = parseMessage(FromPage, JSON.stringify(message)) !== null;
    this.#refused = isAcceptable ? null : otherwise;
    if (!isAcceptable) return null;
    this.#pending = [...this.#pending, message];
    return message;
  }

  #answered(command: string, refused: string | null): void {
    const sent = this.#pending.find((message) => message.command === command);
    if (sent === undefined) return;
    this.#forget(command);
    this.#refused = refused;
    // A found song stays on offer if adding it was refused, for another try.
    const isLookupOver =
      sent.type === "ask-link"
        ? refused !== null && this.#lookup?.command === command
        : sent.type === "add-song" && refused === null && this.#lookup?.command === sent.lookup;
    if (!isLookupOver) return;
    this.#stopTimeout();
    this.#lookup = null;
  }

  #timeOut(): void {
    if (this.#lookup === null) return;
    const { command } = this.#lookup;
    this.#stopTimeout();
    this.#forget(command);
    this.#lookup = { status: "failed", command, reason: "timed-out" };
    this.#deps.changed();
  }

  #forget(command: string): void {
    this.#pending = this.#pending.filter((message) => message.command !== command);
  }

  #stopTimeout(): void {
    this.#cancelTimeout?.();
    this.#cancelTimeout = null;
  }
}
