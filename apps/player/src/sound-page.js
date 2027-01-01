// Types are checked by tsconfig.page.json, which has the DOM library.
import { PageLife, SoundPage } from "./sound-page-rules.js";

/**
 * @typedef {{
 *   Player: new (id: string, options: Record<string, unknown>) => {
 *     loadVideoById: (videoId: string, startSeconds: number) => void;
 *     cueVideoById: (videoId: string, startSeconds: number) => void;
 *     playVideo: () => void;
 *     pauseVideo: () => void;
 *     stopVideo: () => void;
 *     setVolume: (percent: number) => void;
 *     seekTo: (seconds: number, allowSeekAhead: boolean) => void;
 *     getCurrentTime: () => number;
 *   };
 * }} YoutubeApi
 */

const later = (/** @type {number} */ ms, /** @type {() => void} */ run) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

// Longer than a short break, after which the page connects again by itself.
const PLAYER_GONE_MS = 10_000;

/** @type {SoundPage | null} */
let page = null;
/** @type {unknown[]} */
const pending = [];

function folder() {
  return location.pathname.endsWith("/") ? location.pathname : `${location.pathname}/`;
}

/** @param {Record<string, unknown>} event */
function send(event) {
  void fetch(`${folder()}report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(event),
  }).catch(() => undefined);
}

const life = new PageLife({ later }, send, () => location.reload());

function ready() {
  const api = /** @type {{ YT?: YoutubeApi }} */ (globalThis).YT;
  if (api === undefined) return;
  const player = new api.Player("player", {
    width: 480,
    height: 270,
    playerVars: { autoplay: 1, origin: location.origin },
    events: {
      onReady: () => {
        life.ready();
        page = new SoundPage(player, { later }, send);
        for (const call of pending.splice(0)) page.obey(/** @type {never} */ (call));
      },
      onStateChange: (/** @type {{ data: number }} */ event) => page?.stateChanged(event.data),
      onError: (/** @type {{ data: number }} */ event) => page?.failed(event.data),
    },
  });
}

/** @type {{ onYouTubeIframeAPIReady?: () => void }} */ (globalThis).onYouTubeIframeAPIReady =
  ready;

// Added here, because it must not be ready before the line above, and may fail to load.
const youtube = document.createElement("script");
youtube.src = "https://www.youtube.com/iframe_api";
document.head.append(youtube);

const stream = new EventSource(`${folder()}events`);
/** @type {(() => void) | null} */
let cancelGone = null;
stream.onopen = () => {
  cancelGone?.();
  cancelGone = null;
  life.connected();
};
// The player program has died. Nobody else could stop the music, or close this window.
stream.onerror = () => {
  cancelGone ??= later(PLAYER_GONE_MS, () => window.close());
};
stream.onmessage = (message) => {
  let call = JSON.parse(String(message.data));
  if (call.call === "close") {
    window.close();
    return;
  }
  if (call.call === "leave") {
    life.left();
    stream.close();
    call = { call: "stop" };
  }
  if (page === null) pending.push(call);
  else page.obey(call);
};
