import type { LOOKUP_TIMEOUT_MS } from "@lmq/core/domain/limits.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import { FromPage } from "@lmq/protocol/from-page.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";

// The page may only import types from core. This type makes any other number than the room's an error.
const lookupTimeoutMs: typeof LOOKUP_TIMEOUT_MS = 15_000;

type Videos = Extract<ToPage, { type: "results" }>["videos"];

/** The lookup this page asked for last. Its ID is the command of its find. */
export type Lookup =
  | { readonly status: "asking"; readonly command: string }
  | {
      readonly status: "found";
      readonly command: string;
      readonly videos: Videos;
      readonly added: readonly string[]; // video IDs this page has added from these results
    }
  | {
      readonly status: "failed";
      readonly command: string;
      readonly reason: "timed-out" | "player-failed";
    }
  | null;

/** What the room would not do, and why, so that a page can say it in the right place. */
export type Refusal = {
  readonly action: FromPage["type"];
  readonly reason: string;
  /** For add-song: the answer may arrive when other results are open. */
  readonly videoId?: string;
  /** For remove-song and move-song. */
  readonly entry?: string;
};

/** A change to the queue that the room made, so that a page can say so. */
export type Arranged = {
  readonly action: "remove-song" | "move-song";
  readonly entry: string;
} | null;

type Deps = {
  later: (ms: number, run: () => void) => () => void;
  now: () => number;
  changed: () => void;
};
type Heard = Extract<ToPage, { type: "answer" | "results" | "lookup-failed" }>;

function refusal(message: FromPage, reason: string): Refusal {
  const about =
    message.type === "add-song"
      ? { videoId: message.videoId }
      : "entry" in message
        ? { entry: message.entry }
        : {};
  return { action: message.type, reason, ...about };
}

type WithoutTurn<Message> = Message extends { turn: number } ? Omit<Message, "turn"> : never;

/** What this page asked for and has had no answer to. It outlives a lost connection. */
export class PageActions {
  readonly #deps: Deps;
  #turn = 1;
  #pending: FromPage[] = [];
  #lookup: Lookup = null;
  #refused: Refusal | null = null;
  #arranged: Arranged = null;
  #due = 0;
  #asked = 0;
  #cancelTimeout: (() => void) | null = null;

  constructor(deps: Deps) {
    this.#deps = deps;
  }

  get pending(): readonly FromPage[] {
    return this.#pending;
  }

  /** How many actions have been asked for, so that a page can tell that another one was. */
  get asked(): number {
    return this.#asked;
  }

  get unanswered(): readonly FromPage["type"][] {
    return this.#pending.map((message) => message.type);
  }

  get lookup(): Lookup {
    return this.#lookup;
  }

  get refused(): Refusal | null {
    return this.#refused;
  }

  get arranged(): Arranged {
    return this.#arranged;
  }

  /** Answers the message to send, or null if there is nothing to send. */
  ask(text: string): FromPage | null {
    if (this.unanswered.includes("find")) return null;
    const command = crypto.randomUUID();
    const message = this.#start({ type: "find", command, text: text.trim() }, "search-too-long");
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

  remove(entry: string): FromPage | null {
    const isAsked = this.#pending.some(
      (sent) => sent.type === "remove-song" && sent.entry === entry,
    );
    if (isAsked) return null;
    const command = crypto.randomUUID();
    return this.#start({ type: "remove-song", command, entry }, "not-waiting");
  }

  /** One at a time: a place is counted in the queue as the page last saw it. */
  move(entry: string, toIndex: number): FromPage | null {
    if (this.unanswered.includes("move-song")) return null;
    const command = crypto.randomUUID();
    return this.#start({ type: "move-song", command, entry, toIndex }, "not-waiting");
  }

  skip(play: string): FromPage | null {
    if (this.unanswered.includes("skip-song")) return null;
    const command = crypto.randomUUID();
    return this.#start({ type: "skip-song", command, play }, "stale-play");
  }

  /** Pause or resume. Only one of the two is asked at a time. */
  toggle(type: "pause-room" | "resume-room", play: string | null): FromPage | null {
    const isAsked = this.#pending.some(
      (sent) => sent.type === "pause-room" || sent.type === "resume-room",
    );
    if (isAsked) return null;
    return this.#start({ type, command: crypto.randomUUID(), play }, "stale-play");
  }

  /** One at a time: the page asks for the opposite of what the room last showed it. */
  switchAutoQueue(isOn: boolean): FromPage | null {
    if (this.unanswered.includes("switch-auto-queue")) return null;
    const command = crypto.randomUUID();
    return this.#start({ type: "switch-auto-queue", command, isOn }, "try-again");
  }

  openVote(play: string): FromPage | null {
    if (this.unanswered.includes("open-vote")) return null;
    const command = crypto.randomUUID();
    return this.#start({ type: "open-vote", command, play }, "stale-play");
  }

  /** A changed mind takes the place of an unanswered ballot. */
  castVote(play: string, choice: "skip" | "keep"): FromPage | null {
    const isAsked = this.#pending.some(
      (sent) => sent.type === "cast-vote" && sent.play === play && sent.choice === choice,
    );
    if (isAsked) return null;
    this.#pending = this.#pending.filter((sent) => sent.type !== "cast-vote");
    const command = crypto.randomUUID();
    return this.#start({ type: "cast-vote", command, play, choice }, "stale-play");
  }

  /** Takes the place of an unanswered one, so that only the newest is repeated. */
  setVolume(percent: number): FromPage | null {
    this.#pending = this.#pending.filter((sent) => sent.type !== "set-volume");
    const command = crypto.randomUUID();
    return this.#start({ type: "set-volume", command, percent }, "out-of-range");
  }

  /** Of the turn that was shown when the person was asked. */
  end(turn: number): FromPage | null {
    if (this.unanswered.includes("end-room")) return null;
    const command = crypto.randomUUID();
    return this.#start({ type: "end-room", command }, "forbidden", turn);
  }

  hear(message: Heard): void {
    if (message.type === "answer") this.#answered(message.command, message.refused);
    // Another tab's lookup, or one this page has given up on.
    else if (this.#lookup?.command !== message.lookup || this.#lookup.status === "failed") return;
    else {
      this.#stopTimeout();
      const command = message.lookup;
      const added = this.#lookup.status === "found" ? this.#lookup.added : [];
      this.#lookup =
        message.type === "results"
          ? { status: "found", command, videos: message.videos, added }
          : { status: "failed", command, reason: message.reason };
    }
    this.#deps.changed();
  }

  /** The person closed the results, or does not want to wait for them. */
  dismiss(): void {
    this.#stopTimeout();
    // An add-song stays: the song may be in the queue already, so its answer must be heard.
    if (this.#lookup !== null) this.#forget(this.#lookup.command);
    this.#lookup = null;
    const about = this.#refused?.action;
    if (about === "find" || about === "add-song") this.#refused = null;
  }

  /**
   * The turn of the room that the page shows from now on. What was asked before keeps its own, also
   * when it is sent again, so that the room refuses it if it has slept since.
   */
  enter(turn: number): void {
    this.#turn = turn;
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
    this.#arranged = null;
  }

  /** A message the room cannot accept closes the connection, so it is checked here first. */
  #start(asked: WithoutTurn<FromPage>, otherwise: string, turn = this.#turn): FromPage | null {
    const message: FromPage = { ...asked, turn };
    const isAcceptable = parseMessage(FromPage, JSON.stringify(message)) !== null;
    this.#refused = isAcceptable ? null : refusal(message, otherwise);
    this.#arranged = null;
    this.#asked += 1;
    if (!isAcceptable) return null;
    this.#pending = [...this.#pending, message];
    return message;
  }

  #answered(command: string, refused: string | null): void {
    const sent = this.#pending.find((message) => message.command === command);
    if (sent === undefined) return;
    this.#forget(command);
    // An accepted answer may be to an earlier action than the refused one, so only the next
    // action takes a refusal away.
    if (refused !== null) this.#refused = refusal(sent, refused);
    if (sent.type === "add-song" && refused === null) this.#remember(sent);
    if ((sent.type === "remove-song" || sent.type === "move-song") && refused === null) {
      this.#arranged = { action: sent.type, entry: sent.entry };
    }
    if (sent.type !== "find" || refused === null || this.#lookup?.command !== command) return;
    this.#stopTimeout();
    this.#lookup = null;
  }

  /** The results say that the song is in, until the page closes them. */
  #remember({ lookup, videoId }: Extract<FromPage, { type: "add-song" }>): void {
    const current = this.#lookup;
    if (current?.status !== "found" || current.command !== lookup) return;
    if (current.added.includes(videoId)) return;
    this.#lookup = { ...current, added: [...current.added, videoId] };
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
