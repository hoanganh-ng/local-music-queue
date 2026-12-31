import { render } from "preact";
import { App } from "./app.tsx";
import type { Environment } from "./environment.ts";
import { openSessionChannel } from "./signed-out.ts";

async function readPicture(address: string): Promise<Uint8ClampedArray> {
  const picture = new Image();
  // Without this the browser does not let the page read the pixels back.
  picture.crossOrigin = "anonymous";
  picture.src = address;
  await picture.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: 48, height: 27 });
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("No canvas to draw on");
  context.drawImage(picture, 0, 0, 48, 27);
  return context.getImageData(0, 0, 48, 27).data;
}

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
