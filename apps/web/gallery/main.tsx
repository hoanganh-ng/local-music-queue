// A tool for looking at every state of the pages. It is never part of the build.
import { render } from "preact";
import { App } from "../src/app.tsx";
import type { Environment } from "../src/environment.ts";
import { readPicture } from "../src/read-picture.ts";
import type { SocketEvents } from "../src/room-connection.ts";
import "../src/style/main.css";
import "./switches.css";
import { answerRead, listOf } from "./activity-scenes.ts";
import { sceneNow } from "./room-scenes.ts";
import { type Scene, scenes } from "./scenes.ts";
import { Switches } from "./switches.tsx";

const query = new URLSearchParams(window.location.search);
const scene = scenes.find((each) => each.id === query.get("scene")) ?? scenes[0];
const mode = query.get("mode");
if (mode === "light" || mode === "dark") document.documentElement.style.colorScheme = mode;

/** Storage that forgets on reload, so that one scene leaves nothing for the next. */
function storageWith(rooms: NonNullable<Scene["remembered"]>): Storage {
  const kept = new Map([["rooms", JSON.stringify(rooms)]]);
  return {
    get length() {
      return kept.size;
    },
    key: (index) => [...kept.keys()][index] ?? null,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
    clear: () => kept.clear(),
  };
}

/** The other end of the page's connection, as far as the scene says. */
function openRoom(shown: Scene, events: SocketEvents) {
  const { closes, view, sleeping, heard, drops, log = [] } = shown;
  const tell = (message: object) => events.received(JSON.stringify(message));
  if (closes !== undefined) window.setTimeout(() => events.closed(closes), 50);
  if (view !== undefined || sleeping !== undefined) {
    window.setTimeout(() => {
      events.opened();
      tell({ type: "welcome", who: "person-1", expiresAt: 1, now: sceneNow });
      tell(view === undefined ? { type: "sleeping", view: sleeping } : { type: "room", view });
      if (shown.log !== undefined) tell(listOf(log, null));
      if (shown.news !== undefined) tell({ type: "log", lines: shown.news });
      if (drops) events.closed(1006);
    }, 50);
  }
  // For trying by hand, or by a script, what the room tells by itself.
  Object.assign(window, { tellPage: tell, dropPage: () => events.closed(1006) });
  const send = (text: string) => {
    const sent = JSON.parse(text);
    for (const message of [...(heard?.(sent) ?? []), ...answerRead(log, sent)]) {
      window.setTimeout(() => tell(message), 10);
    }
  };
  return { send, close: () => {} };
}

function environmentFor(shown: Scene): Environment {
  let hasChanged = false;
  return {
    fetch: async (path, init) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") hasChanged = true;
      const request = `${method} ${path}`;
      const [status, body] = (hasChanged ? shown.onceChanged?.[request] : undefined) ??
        shown.cloud[request] ?? [404];
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    },
    openSocket: (_room, _deliberate, events) => openRoom(shown, events),
    copy: async () => {
      if (shown.isCopyRefused) throw new Error("This scene refuses to copy");
    },
    // Room scenes show real songs, or their colours could not be judged.
    readPicture:
      shown.view === undefined
        ? async () => {
            throw new Error("This scene loads no pictures");
          }
        : readPicture,
    // At once, so that nobody waits three seconds to see a speaker found offline.
    later: (_ms, run) => {
      if (shown.isHeld) return () => {};
      const timer = window.setTimeout(run, 50);
      return () => window.clearTimeout(timer);
    },
    now: shown.view === undefined ? Date.now : () => sceneNow,
    random: Math.random,
    storage: storageWith(shown.remembered ?? []),
    channel: { announceSignOut: () => {}, onSignedOut: () => () => {}, close: () => {} },
    userAgent: shown.userAgent ?? navigator.userAgent,
  };
}

/** Does what a person would, once the page offers it. */
function act(shown: Scene, presses: readonly string[], tries = 50): void {
  const [press, ...rest] = presses;
  if (press === undefined) return;
  const inside = document.querySelector("dialog[open]") ?? document;
  const button = [...inside.querySelectorAll("button")].find((each) =>
    [each.title || each.textContent, each.ariaLabel].includes(press),
  );
  if (button === undefined || button.disabled) {
    if (tries > 0) window.setTimeout(() => act(shown, presses, tries - 1), 40);
    return;
  }
  const label = [...document.querySelectorAll("label")].find(
    (each) => each.textContent === shown.typed?.[0],
  );
  if (shown.typed !== undefined && label?.control instanceof HTMLInputElement) {
    label.control.value = shown.typed[1];
  }
  button.click();
  window.setTimeout(() => act(shown, rest), 40);
}

/** Puts the keyboard's focus on a button, once there is one, as the Tab key would. */
function focus(name: string, tries = 50): void {
  const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  if (button !== null) button.focus();
  else if (tries > 0) window.setTimeout(() => focus(name, tries - 1), 40);
}

const root = document.getElementById("app");
if (root !== null && scene !== undefined) {
  // The app reads the address once, so it is set before the first draw.
  if (scene.path !== undefined) window.history.replaceState(null, "", scene.path);
  render(
    <>
      <App environment={environmentFor(scene)} />
      {!query.has("bare") && <Switches scene={scene.id} mode={mode ?? "device"} />}
    </>,
    root,
  );
  act(scene, [...(scene.press === undefined ? [] : [scene.press]), ...(scene.after ?? [])]);
  if (scene.focus !== undefined) focus(scene.focus);
  const { scrolled } = scene;
  if (scrolled !== undefined) {
    window.setTimeout(() => document.querySelector(".halves")?.scrollTo(0, scrolled), 500);
  }
}
