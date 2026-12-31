// Types are checked by tsconfig.page.json, which has the DOM library.

const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;
const CUED = 5;
const POSITION_MS = 5_000;

/**
 * @typedef {{
 *   loadVideoById: (videoId: string, startSeconds: number) => void;
 *   cueVideoById: (videoId: string, startSeconds: number) => void;
 *   playVideo: () => void;
 *   pauseVideo: () => void;
 *   stopVideo: () => void;
 *   setVolume: (percent: number) => void;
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

/**
 * @param {YoutubePlayer} player
 * @param {Clock} clock
 * @param {(event: Record<string, unknown>) => void} report
 */
export function createSoundPage(player, clock, report) {
  /** @type {string | null} */
  let play = null;
  let wantsPaused = false;
  let started = false;
  let finished = false;
  let armed = false;
  let lastState = -1;
  /** @type {Record<string, unknown> | null} */
  let outcome = null;
  /** @type {(() => void) | null} */
  let cancelPosition = null;

  return {
    /** @param {SoundCall} call */
    obey(call) {
      if (call.call === "setVolume") player.setVolume(call.percent);
      else if (call.call === "play") start(call);
      else if (call.call === "pause") pause();
      else if (call.call === "resume") resume();
      else if (call.call === "stop") stop();
    },
    /** @param {number} state */
    stateChanged(state) {
      if (play === null || finished) return;
      if (!armed) {
        if (state === ENDED) return;
        armed = true;
      }
      lastState = state;
      if (state === PLAYING) {
        markStarted();
        // YouTube ignores a pause while it is still loading.
        if (wantsPaused) player.pauseVideo();
      }
      else if (state === PAUSED || state === CUED) held();
      else if (state === ENDED && started) finish({ type: "ended", play });
    },
    /** @param {number} code */
    failed(code) {
      if (play === null || finished) return;
      finish({ type: "failed", play, why: reasonFor(code) });
    },
  };

  /** @param {Extract<SoundCall, { call: "play" }>} call */
  function start(call) {
    if (play === call.play && finished) {
      // It arrives again only if the player missed how it finished.
      if (outcome !== null) report(outcome);
      return;
    }
    if (play === call.play) {
      wantsPaused = call.isPaused;
      if (call.isPaused) pause();
      else resume();
      return;
    }
    stopPosition();
    play = call.play;
    wantsPaused = call.isPaused;
    started = false;
    finished = false;
    armed = false;
    lastState = -1;
    if (call.isPaused) player.cueVideoById(call.videoId, call.fromSeconds);
    else player.loadVideoById(call.videoId, call.fromSeconds);
  }

  function pause() {
    wantsPaused = true;
    player.pauseVideo();
    if (!started && (lastState === PAUSED || lastState === CUED)) markStarted();
  }

  function resume() {
    wantsPaused = false;
    player.playVideo();
  }

  function stop() {
    stopPosition();
    play = null;
    started = false;
    finished = false;
    armed = false;
    player.stopVideo();
  }

  function held() {
    if (wantsPaused) markStarted();
    else player.playVideo();
  }

  /** @param {Record<string, unknown>} event */
  function finish(event) {
    finished = true;
    outcome = event;
    stopPosition();
    report(event);
  }

  function markStarted() {
    if (started || play === null) return;
    started = true;
    report({ type: "started", play });
    schedulePosition();
  }

  function schedulePosition() {
    stopPosition();
    cancelPosition = clock.later(POSITION_MS, () => {
      if (play === null || !started || finished) return;
      report({ type: "position", play, seconds: player.getCurrentTime() });
      schedulePosition();
    });
  }

  function stopPosition() {
    cancelPosition?.();
    cancelPosition = null;
  }
}

/** @param {number} code */
function reasonFor(code) {
  if (code === 101 || code === 150) return "This song cannot be played outside YouTube";
  if (code === 2 || code === 100) return "This song is not available";
  return "The player had a problem";
}
