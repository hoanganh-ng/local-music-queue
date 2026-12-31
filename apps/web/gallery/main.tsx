// A tool for looking at every state of the pages. It is never part of the build.
import { render } from "preact";
import { App } from "../src/app.tsx";
import type { Environment } from "../src/environment.ts";
import "../src/style/main.css";
import "./switches.css";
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

function environmentFor(shown: Scene): Environment {
  return {
    fetch: async (path, init) => {
      const [status, body] = shown.cloud[`${init?.method ?? "GET"} ${path}`] ?? [404];
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    },
    openSocket: (_room, _deliberate, events) => {
      const { closes } = shown;
      if (closes !== undefined) window.setTimeout(() => events.closed(closes), 50);
      return { send: () => {}, close: () => {} };
    },
    copy: async () => {},
    readPicture: async () => {
      throw new Error("The gallery loads no pictures");
    },
    // At once, so that nobody waits three seconds to see a speaker found offline.
    later: (_ms, run) => {
      if (shown.isHeld) return () => {};
      const timer = window.setTimeout(run, 50);
      return () => window.clearTimeout(timer);
    },
    now: Date.now,
    random: Math.random,
    storage: storageWith(shown.remembered ?? []),
    channel: { announceSignOut: () => {}, onSignedOut: () => () => {}, close: () => {} },
    userAgent: shown.userAgent ?? navigator.userAgent,
  };
}

/** Does what a person would, once the page offers it. */
function act(shown: Scene, tries = 50): void {
  const { typed, press } = shown;
  if (press === undefined) return;
  const button = [...document.querySelectorAll("button")].find(
    (each) => each.textContent === press,
  );
  if (button === undefined || button.disabled) {
    if (tries > 0) window.setTimeout(() => act(shown, tries - 1), 40);
    return;
  }
  const label = [...document.querySelectorAll("label")].find(
    (each) => each.textContent === typed?.[0],
  );
  if (typed !== undefined && label?.control instanceof HTMLInputElement) {
    label.control.value = typed[1];
  }
  button.click();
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
  act(scene);
}
