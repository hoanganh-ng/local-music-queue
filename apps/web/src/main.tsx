import { render } from "preact";
import { App } from "./app.tsx";
import type { Environment } from "./environment.ts";
import { readPicture } from "./read-picture.ts";
import { openSessionChannel } from "./signed-out.ts";

const environment: Environment = {
  fetch: (path, init) => fetch(path, init),
  openSocket: (room, deliberate, events) => {
    const url = new URL(`/api/rooms/${encodeURIComponent(room)}/page`, window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    if (deliberate) url.searchParams.set("deliberate", "1");
    const socket = new WebSocket(url);
    socket.addEventListener("open", () => events.opened());
    socket.addEventListener("message", (event) => events.received(event.data));
    socket.addEventListener("close", (event) => events.closed(event.code));
    return {
      send: (text) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(text);
      },
      close: () => socket.close(),
    };
  },
  // Async, so that a browser without a clipboard rejects instead of throwing.
  copy: async (text) => navigator.clipboard.writeText(text),
  readPicture,
  later: (ms, run) => {
    const timer = window.setTimeout(run, ms);
    return () => window.clearTimeout(timer);
  },
  now: Date.now,
  random: Math.random,
  storage: window.localStorage,
  channel: openSessionChannel(),
  userAgent: navigator.userAgent,
};

const root = document.getElementById("app");
if (root !== null) render(<App environment={environment} />, root);
