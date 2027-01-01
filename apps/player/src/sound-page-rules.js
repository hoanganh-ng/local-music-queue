// Types are checked by tsconfig.page.json, which has the DOM library.

const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;
const CUED = 5;
const POSITION_MS = 5_000;
const ALIVE_MS = 5_000;
const READY_MS = 30_000;
const START_SLACK_SECONDS = 2;

/**
 * @typedef {{
 *   loadVideoById: (videoId: string, startSeconds: number) => void;
 *   cueVideoById: (videoId: string, startSeconds: number) => void;
 *   playVideo: () => void;
 *   pauseVideo: () => void;
 *   stopVideo: () => void;
 *   setVolume: (percent: number) => void;
 *   seekTo: (seconds: number, allowSeekAhead: boolean) => void;
 *   getCurrentTime: () => number;
 * }} YoutubePlayer
 *
 * @typedef {{
 *   later: (ms: number, run: () => void) => () => void;
 * }} Clock
 *
 * @typedef {{ call: "play"; play: string; videoId: string; fromSeconds: number; isPaused: boolean }
 *   | { call: "pause" }
 *   | { call: "resume" }
 *   | { call: "stop" }
 *   | { call: "setVolume"; percent: number }} SoundCall
 */

/** Says the page is alive, and reloads it if YouTube's player never becomes ready. */
export class PageLife {
  #clock;
  #report;
  #reload;
  #isReady = false;
  #hasLeft = false;
  /** @type {(() => void) | null} */
  #cancelAlive = null;
  /** @type {(() => void) | null} */
  #cancelReload = null;

  /**
   * @param {Clock} clock
   * @param {(event: Record<string, unknown>) => void} report
   * @param {() => void} reload
   */
  constructor(clock, report, reload) {
    this.#clock = clock;
    this.#report = report;
    this.#reload = reload;
    // Counted from loading, so a missing YouTube script is covered too.
    this.#cancelReload = clock.later(READY_MS, () => this.#reload());
  }

  connected() {
    if (this.#hasLeft) return;
    this.#sayAlive();
    this.#scheduleAlive();
  }

  ready() {
    if (this.#hasLeft) return;
    this.#isReady = true;
    this.#cancelReload?.();
    this.#cancelReload = null;
    this.#sayAlive();
  }

  left() {
    this.#hasLeft = true;
    this.#cancelAlive?.();
    this.#cancelAlive = null;
    this.#cancelReload?.();
    this.#cancelReload = null;
  }

  #sayAlive() {
    this.#report({ type: "alive", isReady: this.#isReady });
  }

  #scheduleAlive() {
    this.#cancelAlive?.();
    this.#cancelAlive = this.#clock.later(ALIVE_MS, () => {
      if (this.#hasLeft) return;
      this.#sayAlive();
      this.#scheduleAlive();
    });
  }
}

export class SoundPage {
  #player;
  #clock;
  #report;
  /** @type {string | null} */
  #play = null;
  #wantsPaused = false;
  #hasStarted = false;
  #fromSeconds = 0;
  #lastState = -1;
  /** Set once an event has come that can belong to this play and not to the one before it. */
  #isArmed = false;
  /** @type {Record<string, unknown> | null} */
  #outcome = null;
  /** @type {(() => void) | null} */
  #cancelPosition = null;

  /**
   * @param {YoutubePlayer} player
   * @param {Clock} clock
   * @param {(event: Record<string, unknown>) => void} report
   */
  constructor(player, clock, report) {
    this.#player = player;
    this.#clock = clock;
    this.#report = report;
  }

  /** @param {SoundCall} call */
  obey(call) {
    if (call.call === "setVolume") this.#player.setVolume(call.percent);
    else if (call.call === "play") this.#start(call);
    else if (call.call === "pause") this.#pause();
    else if (call.call === "resume") this.#resume();
    else if (call.call === "stop") this.#stop();
  }

  /** @param {number} state */
  stateChanged(state) {
    if (this.#play === null || this.#outcome !== null) return;
    if (!this.#isArmed && state === ENDED) return;
    this.#isArmed = true;
    this.#lastState = state;
    if (state === PLAYING) {
      this.#correctStart();
      this.#markStarted();
      // YouTube ignores a pause while it is still loading.
      if (this.#wantsPaused) this.#player.pauseVideo();
    } else if (state === PAUSED || state === CUED) {
      if (this.#wantsPaused) this.#markStarted();
      else this.#player.playVideo();
    } else if (state === ENDED && this.#hasStarted) {
      this.#finish({ type: "ended", play: this.#play });
    }
  }

  /** @param {number} code */
  failed(code) {
    if (this.#play === null || this.#outcome !== null) return;
    this.#finish({ type: "failed", play: this.#play, why: reasonFor(code) });
  }

  /** @param {Extract<SoundCall, { call: "play" }>} call */
  #start(call) {
    if (this.#play === call.play) {
      // It arrives again after the stream broke. If it has finished, the player missed that.
      if (this.#outcome !== null) this.#report(this.#outcome);
      else if (call.isPaused) this.#pause();
      else this.#resume();
      return;
    }
    this.#clear(call.play);
    this.#wantsPaused = call.isPaused;
    this.#fromSeconds = call.fromSeconds;
    if (call.isPaused) this.#player.cueVideoById(call.videoId, call.fromSeconds);
    else this.#player.loadVideoById(call.videoId, call.fromSeconds);
  }

  #pause() {
    this.#wantsPaused = true;
    this.#player.pauseVideo();
    if (this.#lastState === PAUSED || this.#lastState === CUED) this.#markStarted();
  }

  #resume() {
    this.#wantsPaused = false;
    this.#player.playVideo();
  }

  #stop() {
    this.#clear(null);
    this.#player.stopVideo();
  }

  /** @param {string | null} play */
  #clear(play) {
    this.#stopPosition();
    this.#play = play;
    this.#hasStarted = false;
    this.#isArmed = false;
    this.#lastState = -1;
    this.#outcome = null;
  }

  /** With a profile it knows, YouTube starts the first song at 0, whatever it was told. */
  #correctStart() {
    const from = this.#fromSeconds;
    this.#fromSeconds = 0;
    if (this.#player.getCurrentTime() < from - START_SLACK_SECONDS) this.#player.seekTo(from, true);
  }

  #markStarted() {
    if (this.#hasStarted || this.#play === null) return;
    this.#hasStarted = true;
    this.#report({ type: "started", play: this.#play });
    this.#schedulePosition();
  }

  /** @param {Record<string, unknown>} outcome */
  #finish(outcome) {
    this.#outcome = outcome;
    this.#stopPosition();
    this.#report(outcome);
  }

  #schedulePosition() {
    this.#cancelPosition = this.#clock.later(POSITION_MS, () => {
      this.#report({
        type: "position",
        play: this.#play,
        seconds: this.#player.getCurrentTime(),
      });
      this.#schedulePosition();
    });
  }

  #stopPosition() {
    this.#cancelPosition?.();
    this.#cancelPosition = null;
  }
}

/** @param {number} code */
function reasonFor(code) {
  if (code === 101 || code === 150) return "This song cannot be played outside YouTube";
  if (code === 2 || code === 100) return "This song is not available";
  return "The player had a problem";
}
