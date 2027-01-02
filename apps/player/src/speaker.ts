import type { PlayId } from "@lmq/core/domain/ids.ts";
import type { VideoId } from "@lmq/core/domain/song.ts";
import type { HeldPlay } from "@lmq/core/usecases/connect-player.ts";
import type { FailureReason } from "@lmq/protocol/failure-reasons.ts";
import type { AskedSong } from "./asked-song.ts";

const START_LIMIT_MS = 45_000;
const POSITION_SLACK_SECONDS = 2;

export type Sound = {
  play(play: PlayId, videoId: VideoId, fromSeconds: number, isPaused: boolean): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setVolume(percent: number): void;
};

export type SoundEvent = { readonly play: PlayId } & (
  | { readonly type: "started" | "ended" }
  | { readonly type: "failed"; readonly why: FailureReason }
  | { readonly type: "position"; readonly seconds: number }
);

export type PlaybackCommand = {
  readonly number: number;
  readonly play: {
    readonly id: PlayId;
    readonly videoId: VideoId;
    readonly fromSeconds: number;
  } | null;
  readonly isPaused: boolean;
  readonly volume: number;
};

export type PlayReport =
  | { readonly type: "started" | "ended"; readonly play: PlayId }
  | { readonly type: "failed"; readonly play: PlayId; readonly why: FailureReason }
  | { readonly type: "position"; readonly play: PlayId; readonly seconds: number };

type Current = {
  id: PlayId;
  started: boolean;
  paused: boolean;
  finished: "ended" | "failed" | null;
  hadStarted: boolean;
  why: FailureReason | null;
  /** A pause can move the estimate without a new measurement from the page. */
  measured: Position | null;
  heard: Position;
  /** Where the room was last told it is. Small differences add up, so they are measured from here. */
  told: Position;
  /** Where the room was told the sound stood still, or null while it goes on. */
  stuckAt: number | null;
};

type Position = { readonly seconds: number; readonly at: number };

export class Speaker {
  readonly #sound: Sound;
  readonly #report: (report: PlayReport) => void;
  readonly #now: () => number;
  readonly #later: (ms: number, run: () => void) => () => void;
  readonly #asked: AskedSong;
  #highest = 0;
  #current: Current | null = null;
  readonly #done = new Set<PlayId>();
  #cancelStart: (() => void) | null = null;

  constructor(deps: {
    sound: Sound;
    report: (report: PlayReport) => void;
    now: () => number;
    later: (ms: number, run: () => void) => () => void;
    asked: AskedSong;
  }) {
    this.#sound = deps.sound;
    this.#report = deps.report;
    this.#now = deps.now;
    this.#later = deps.later;
    this.#asked = deps.asked;
  }

  obey(command: PlaybackCommand): void {
    if (command.number <= this.#highest) return;
    this.#highest = command.number;
    const wanted = command.play;
    if (wanted === null) {
      this.#sound.setVolume(command.volume);
      this.#drop();
      this.#current = null;
      return;
    }
    if (this.#current?.id === wanted.id && this.#current.finished === null) {
      this.#sound.setVolume(command.volume);
      this.#setPaused(command.isPaused);
      return;
    }
    if (this.#done.has(wanted.id)) {
      this.#sound.setVolume(command.volume);
      this.#drop();
      if (this.#current?.id !== wanted.id) this.#current = null;
      return;
    }
    this.#start(wanted, command.isPaused, command.volume);
  }

  hear(event: SoundEvent): void {
    const current = this.#current;
    if (current === null || current.id !== event.play || current.finished !== null) return;
    if (event.type === "started") this.#started(current);
    else if (event.type === "ended") this.#ended(current);
    else if (event.type === "failed") this.#failed(current, event.why);
    else if (event.type === "position") this.#position(current, event.seconds);
  }

  get held(): HeldPlay | null {
    const current = this.#current;
    if (current === null) return null;
    if (current.finished === "ended") return { play: current.id, state: "ended" };
    if (current.finished === "failed") {
      return {
        play: current.id,
        state: "failed",
        hadStarted: current.hadStarted,
        why: current.why ?? "The player had a problem",
      };
    }
    if (!current.started) return { play: current.id, state: "loading" };
    const atSeconds = this.#since(current, current.heard).seconds;
    return current.paused
      ? { play: current.id, state: "paused", atSeconds }
      : { play: current.id, state: "sounding", atSeconds };
  }

  /** On a new connection the room does not know that the sound stands still. */
  reconnected(): void {
    if (this.#current !== null) this.#current.stuckAt = null;
  }

  reportLastPosition(): void {
    const current = this.#current;
    if (!current?.started || current.paused || current.finished !== null) return;
    const { measured } = current;
    if (!measured || this.#now() - measured.at <= POSITION_SLACK_SECONDS * 1_000) return;
    // A frozen page may have been silent for the entire timeout.
    this.#report({ type: "position", play: current.id, seconds: measured.seconds });
  }

  forget(): void {
    this.#stopStart();
    this.#sound.stop();
    this.#current = null;
    this.#done.clear();
    this.#highest = 0;
  }

  #start(
    wanted: { id: PlayId; videoId: VideoId; fromSeconds: number },
    isPaused: boolean,
    volume: number,
  ): void {
    this.#drop();
    const now = this.#now();
    const from = { seconds: wanted.fromSeconds, at: now };
    this.#current = {
      id: wanted.id,
      started: false,
      paused: isPaused,
      finished: null,
      hadStarted: false,
      why: null,
      measured: null,
      heard: from,
      told: from,
      stuckAt: null,
    };
    const left = START_LIMIT_MS - (now - this.#asked.firstAskedAt(wanted.id, now));
    if (left <= 0) {
      // Nothing left of the 45 seconds: fail without touching the sound.
      this.#current.finished = "failed";
      this.#current.why = "The song took too long to start";
      this.#done.add(wanted.id);
      this.#report({ type: "failed", play: wanted.id, why: "The song took too long to start" });
      return;
    }
    this.#sound.setVolume(volume);
    this.#sound.play(wanted.id, wanted.videoId, wanted.fromSeconds, isPaused);
    this.#cancelStart = this.#later(left, () => this.#tooSlow());
  }

  #drop(): void {
    this.#stopStart();
    if (this.#current === null) return;
    this.#done.add(this.#current.id);
    this.#sound.stop();
  }

  #setPaused(isPaused: boolean): void {
    const current = this.#current;
    if (current === null || current.paused === isPaused) return;
    current.heard = this.#since(current, current.heard);
    current.told = this.#since(current, current.told);
    current.paused = isPaused;
    if (isPaused) this.#sound.pause();
    else this.#sound.resume();
  }

  #started(current: Current): void {
    if (current.started) return;
    current.heard = this.#since(current, current.heard);
    current.told = this.#since(current, current.told);
    current.started = true;
    current.hadStarted = true;
    this.#stopStart();
    this.#asked.started(current.id);
    this.#report({ type: "started", play: current.id });
  }

  #ended(current: Current): void {
    if (!current.started) return;
    current.finished = "ended";
    this.#done.add(current.id);
    this.#stopStart();
    this.#sound.stop();
    this.#report({ type: "ended", play: current.id });
  }

  #failed(current: Current, why: FailureReason): void {
    current.finished = "failed";
    current.why = why;
    this.#done.add(current.id);
    this.#stopStart();
    this.#sound.stop();
    this.#report({ type: "failed", play: current.id, why });
  }

  #tooSlow(): void {
    const current = this.#current;
    if (current === null || current.started || current.finished !== null) return;
    this.#failed(current, "The song took too long to start");
  }

  #position(current: Current, seconds: number): void {
    if (!current.started) return;
    current.heard = { seconds, at: this.#now() };
    current.measured = current.heard;
    const expected = this.#since(current, current.told).seconds;
    if (Math.abs(seconds - expected) <= POSITION_SLACK_SECONDS) {
      current.stuckAt = null;
      return;
    }
    // Told once, not every few seconds for as long as it stands still.
    if (current.stuckAt !== null && Math.abs(seconds - current.stuckAt) < 1) return;
    current.told = current.heard;
    current.stuckAt = seconds;
    this.#report({ type: "position", play: current.id, seconds });
  }

  /** The position now, if the song went on normally from there. It stands still until it starts. */
  #since(current: Current, from: Position): Position {
    const at = this.#now();
    if (current.paused || !current.started) return { seconds: from.seconds, at };
    return { seconds: from.seconds + Math.max(0, at - from.at) / 1_000, at };
  }

  #stopStart(): void {
    this.#cancelStart?.();
    this.#cancelStart = null;
  }
}
