import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import type { SleepingView } from "@lmq/core/usecases/sleeping-view.ts";
import { CLOSED, KEEP_ALIVE, parseMessage, reconnectDelay } from "@lmq/protocol/connection.ts";
import type { FromPage } from "@lmq/protocol/from-page.ts";
import { ToPage } from "@lmq/protocol/to-page.ts";
import { type Activity, ActivityLog } from "./activity-log.ts";
import { type Arranged, type Lookup, PageActions, type Refusal } from "./page-actions.ts";

export type Socket = { send(text: string): void; close(): void };
export type SocketEvents = {
  opened(): void;
  received(data: unknown): void;
  closed(code: number): void;
};
export type ConnectionDeps = {
  openSocket: (deliberate: boolean, events: SocketEvents) => Socket;
  /** A page cannot see why a connection was refused, so it asks. */
  isSignedOut: () => Promise<boolean>;
  later: (ms: number, run: () => void) => () => void;
  now: () => number;
  random: () => number;
};

type Status = "connecting" | "open" | "ended" | "not-a-member" | "signed-out";
export type RoomState = {
  readonly status: Status;
  readonly view: RoomView | null;
  readonly sleeping: SleepingView | null; // `view` is null then, and the other way round
  readonly lookup: Lookup;
  readonly refused: Refusal | null; // why the room would not do what was last asked
  readonly arranged: Arranged;
  readonly cloudAheadMs: number; // how far the cloud's clock is ahead of this computer's
  readonly unanswered: readonly FromPage["type"][];
  readonly asked: number; // how many actions this page has asked for
  readonly who: string | null; // whose name the connection is in
  readonly activity: Activity;
  readonly activitySince: number | null; // the newest line when the page opened, once known
  readonly activityByAnother: number; // the newest line by another person, kept or not
};

/** One page's connection to its room. It reconnects by itself until the room is gone for it. */
export class RoomConnection {
  readonly #deps: ConnectionDeps;
  readonly #actions: PageActions;
  readonly #log = new ActivityLog();
  readonly #listeners = new Set<() => void>();
  #status: Status = "connecting";
  #view: RoomView | null = null;
  #sleeping: SleepingView | null = null;
  #turn: number | null = null; // of what was last shown
  #heardSleep = false; // on this connection, which therefore has brought no activity
  #who: string | null = null;
  #cloudAheadMs = 0;
  #socket: Socket | null = null;
  #generation = 0;
  #attempt = 0;
  #hasOpened = false; // at least once
  #isOpen = false; // now
  #isMember = false; // the room has shown itself on this connection
  #isStopped = false;
  #cancelWait: (() => void) | null = null;
  #cancelPing: (() => void) | null = null;
  #cancelLost: (() => void) | null = null;

  constructor(deps: ConnectionDeps) {
    this.#deps = deps;
    this.#actions = new PageActions({ ...deps, changed: () => this.#changed() });
    this.#open();
  }

  get state(): RoomState {
    const { lookup, refused, arranged, unanswered, asked } = this.#actions;
    const cloudAheadMs = this.#cloudAheadMs;
    const status = this.#status;
    const view = this.#view;
    const sleeping = this.#sleeping;
    const who = this.#who;
    const heard = { lookup, refused, arranged, unanswered, asked };
    const { state: activity, listedUpTo: activitySince, byAnother } = this.#log;
    const log = { activity, activitySince, activityByAnother: byAnother };
    return { status, view, sleeping, who, cloudAheadMs, ...heard, ...log };
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  ask(text: string): void {
    if (this.#isAwake) this.#deliver(this.#actions.ask(text));
  }

  add(videoId: string): void {
    if (this.#isAwake) this.#deliver(this.#actions.add(videoId));
  }

  remove(entry: string): void {
    if (this.#isAwake) this.#deliver(this.#actions.remove(entry));
  }

  move(entry: string, toIndex: number): void {
    if (this.#isAwake) this.#deliver(this.#actions.move(entry, toIndex));
  }

  skip(play: string): void {
    if (this.#isAwake) this.#deliver(this.#actions.skip(play));
  }

  pause(play: string | null): void {
    if (this.#isAwake) this.#deliver(this.#actions.toggle("pause-room", play));
  }

  resume(play: string | null): void {
    if (this.#isAwake) this.#deliver(this.#actions.toggle("resume-room", play));
  }

  setVolume(percent: number): void {
    if (this.#isAwake) this.#deliver(this.#actions.setVolume(percent));
  }

  switchAutoQueue(isOn: boolean): void {
    if (this.#isAwake) this.#deliver(this.#actions.switchAutoQueue(isOn));
  }

  openVote(play: string): void {
    if (this.#isAwake) this.#deliver(this.#actions.openVote(play));
  }

  castVote(play: string, choice: "skip" | "keep"): void {
    if (this.#isAwake) this.#deliver(this.#actions.castVote(play, choice));
  }

  /** Not one of the page's actions: it is not repeated, and no answer to it is awaited. */
  readOlder(): void {
    if (!this.#isAwake || !this.#isMember) return;
    const before = this.#log.askOlder();
    if (before === null) return;
    const message: FromPage = { type: "read-activity", command: crypto.randomUUID(), before };
    this.#socket?.send(JSON.stringify(message));
    this.#changed();
  }

  dismiss(): void {
    this.#actions.dismiss();
    this.#changed();
  }

  /** The turn that was shown when the person was asked. */
  end(turn: number): void {
    if (!this.#isStopped) this.#deliver(this.#actions.end(turn));
  }

  /** The computer woke or the network returned: find out now, not after a long delay. */
  wake(): void {
    if (this.#isStopped) return;
    this.#actions.expire();
    if (this.#socket === null) this.#open();
    else if (this.#isOpen && this.#cancelLost === null) this.#ping();
  }

  close(): void {
    this.#isStopped = true;
    this.#cancelWait?.();
    this.#actions.drop();
    this.#dropSocket();
  }

  /** While the room sleeps, nothing but ending it is asked of it. */
  get #isAwake(): boolean {
    return !this.#isStopped && this.#sleeping === null;
  }

  #deliver(message: FromPage | null): void {
    if (message !== null) {
      if (this.#isMember) this.#socket?.send(JSON.stringify(message));
      else if (this.#socket === null) this.#open();
    }
    this.#changed();
  }

  #open(): void {
    this.#cancelWait?.();
    this.#dropSocket();
    const generation = this.#generation;
    const isCurrent = () => generation === this.#generation;
    this.#socket = this.#deps.openSocket(!this.#hasOpened, {
      opened: () => {
        if (!isCurrent()) return;
        this.#isOpen = true;
        this.#hasOpened = true;
        this.#schedulePing();
      },
      received: (data) => {
        if (isCurrent()) this.#receive(data);
      },
      closed: (code) => {
        if (isCurrent()) this.#closed(code);
      },
    });
  }

  #receive(data: unknown): void {
    if (data === KEEP_ALIVE.answer) {
      this.#cancelLost?.();
      this.#cancelLost = null;
      // Only now has the connection lasted. One that opens and closes must not be tried every second.
      this.#attempt = 0;
      return;
    }
    const message = typeof data === "string" ? parseMessage(ToPage, data) : null;
    if (message === null) return;
    if (message.type === "welcome") this.#welcome(message.who, message.now);
    else if (message.type === "room") this.#show(message.view as RoomView);
    else if (message.type === "room-ended") this.#finish("ended");
    else if (message.type === "log" || message.type === "activity") this.#hearLog(message);
    else if (message.type === "sleeping") this.#sleep(message.view as SleepingView);
    else this.#actions.hear(message);
  }

  #hearLog(message: Extract<ToPage, { type: "log" | "activity" }>): void {
    if (message.type === "log") this.#log.add(message.lines);
    else this.#log.hear(message);
    this.#changed();
  }

  #welcome(who: string, cloudNow: number): void {
    this.#cloudAheadMs = cloudNow - this.#deps.now();
    const isAnother = this.#who !== null && this.#who !== who;
    this.#who = who;
    if (!isAnother) return;
    // Nothing is repeated under another person's name, and nothing of theirs stays to be seen.
    this.#actions.drop();
    this.#log.clear();
    this.#view = null;
    this.#sleeping = null;
    this.#changed();
  }

  #show(view: RoomView): void {
    this.#enter(view.turn);
    this.#view = view;
    this.#sleeping = null;
    this.#status = "open";
    if (this.#heardSleep) this.#open();
    else this.#join();
    this.#changed();
  }

  #sleep(sleeping: SleepingView): void {
    this.#enter(sleeping.turn);
    this.#sleeping = sleeping;
    this.#view = null;
    this.#status = "open";
    this.#heardSleep = true;
    this.#join();
    this.#changed();
  }

  /** What was asked of the room in another turn is not sent, also if the page missed the change. */
  #enter(turn: number): void {
    if (this.#turn !== null && this.#turn !== turn) this.#actions.drop();
    this.#turn = turn;
    this.#actions.enter(turn);
  }

  /** The first thing a connection shows says that the room knows the page. */
  #join(): void {
    if (this.#isMember) return;
    this.#isMember = true;
    for (const message of this.#actions.pending) this.#socket?.send(JSON.stringify(message));
  }

  #closed(code: number): void {
    const wasOpen = this.#isOpen;
    this.#dropSocket();
    if (code === CLOSED.roomEnded || code === CLOSED.notAMember) {
      this.#finish(code === CLOSED.roomEnded ? "ended" : "not-a-member");
      return;
    }
    // A bad message would be refused again, and after expiry someone else may be signed in.
    if (code === CLOSED.badMessage || code === CLOSED.sessionOver) this.#actions.drop();
    this.#status = "connecting";
    this.#changed();
    if (wasOpen) this.#retry();
    else void this.#askWhyRefused();
  }

  async #askWhyRefused(): Promise<void> {
    const generation = this.#generation;
    const isSignedOut = await this.#deps.isSignedOut().catch(() => false);
    // Something else, such as wake(), may have opened a connection meanwhile.
    if (generation !== this.#generation || this.#isStopped) return;
    if (isSignedOut) this.#finish("signed-out");
    else this.#retry();
  }

  #retry(): void {
    const delay = reconnectDelay(this.#attempt, this.#deps.random());
    this.#attempt += 1;
    this.#cancelWait?.();
    this.#cancelWait = this.#deps.later(delay, () => this.#open());
  }

  #finish(status: Status): void {
    this.#status = status;
    this.close();
    this.#changed();
  }

  #schedulePing(): void {
    this.#cancelPing = this.#deps.later(KEEP_ALIVE.everyMs, () => this.#ping());
  }

  #ping(): void {
    this.#cancelPing?.();
    this.#socket?.send(KEEP_ALIVE.ask);
    this.#cancelLost = this.#deps.later(KEEP_ALIVE.lostAfterMs, () => {
      this.#dropSocket();
      this.#status = "connecting";
      this.#changed();
      this.#retry();
    });
    this.#schedulePing();
  }

  #dropSocket(): void {
    this.#generation += 1;
    this.#isOpen = false;
    this.#isMember = false;
    this.#heardSleep = false;
    this.#log.disconnected();
    this.#cancelPing?.();
    this.#cancelLost?.();
    this.#cancelPing = null;
    this.#cancelLost = null;
    this.#socket?.close();
    this.#socket = null;
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}
