import { request } from "node:http";
import { connect } from "node:net";
import { playId } from "@lmq/core/domain/ids.ts";
import { parseVideoId } from "@lmq/core/domain/song.ts";
import { afterEach, expect, test } from "vitest";
import { startSoundServer } from "../src/sound-server.ts";
import type { SoundEvent } from "../src/speaker.ts";
import { until } from "./stand-in-server.ts";

const parsed = parseVideoId("A1b2C3d4E_5");
if (parsed === null) throw new Error("Bad fixture video");
const VIDEO = parsed;
const PLAY = playId("play-1");

let close: (() => void) | undefined;

afterEach(() => {
  close?.();
  close = undefined;
});

async function started() {
  const events: SoundEvent[] = [];
  const server = await startSoundServer((event) => {
    events.push(event);
  });
  close = () => server.close();
  return { server, events };
}

function parts(address: string) {
  const url = new URL(address);
  const token = url.pathname.split("/").filter(Boolean)[0];
  if (token === undefined) throw new Error("No token");
  return { url, token, origin: url.origin, host: url.host };
}

async function get(address: string, path: string, host?: string) {
  const url = new URL(path, address);
  return fetch(url, host === undefined ? undefined : { headers: { Host: host } });
}

function getWithHost(address: string, path: string, host: string): Promise<number> {
  const url = new URL(path, address);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        headers: { Host: host },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function openEvents(address: string) {
  const { origin, token } = parts(address);
  const response = await fetch(`${origin}/${token}/events`);
  expect(response.ok).toBe(true);
  const reader = response.body?.getReader();
  if (reader === undefined) throw new Error("No body");
  const decoder = new TextDecoder();
  let buffer = "";
  const calls: unknown[] = [];
  let ended = false;
  const pump = (async () => {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        ended = true;
        return;
      }
      buffer += decoder.decode(chunk.value, { stream: true });
      const pieces = buffer.split("\n\n");
      buffer = pieces.pop() ?? "";
      for (const piece of pieces) {
        const line = piece.split("\n").find((entry) => entry.startsWith("data:"));
        if (line !== undefined) calls.push(JSON.parse(line.slice(5).trim()) as unknown);
      }
    }
  })();
  return {
    calls,
    get ended() {
      return ended;
    },
    async next(count: number) {
      await until(() => calls.length >= count || ended);
      return calls;
    },
    close() {
      void reader.cancel();
      void pump;
    },
  };
}

async function readCalls(address: string, count: number, signal?: AbortSignal) {
  const { origin, token } = parts(address);
  const response = await fetch(`${origin}/${token}/events`, signal === undefined ? {} : { signal });
  expect(response.ok).toBe(true);
  const reader = response.body?.getReader();
  if (reader === undefined) throw new Error("No body");
  const decoder = new TextDecoder();
  let buffer = "";
  const calls: unknown[] = [];
  while (calls.length < count) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const pieces = buffer.split("\n\n");
    buffer = pieces.pop() ?? "";
    for (const piece of pieces) {
      const line = piece.split("\n").find((entry) => entry.startsWith("data:"));
      if (line !== undefined) calls.push(JSON.parse(line.slice(5).trim()) as unknown);
    }
  }
  return { calls, reader, response };
}

test("wrong Host is refused", async () => {
  const { server } = await started();
  const { token, url } = parts(server.address);
  expect(url.hostname).toBe("localhost");
  expect(await getWithHost(server.address, `/${token}/`, url.host)).toBe(200);
  for (const host of [`127.0.0.1:${url.port}`, `evil.example:${url.port}`, "localhost"]) {
    expect(await getWithHost(server.address, `/${token}/`, host)).toBe(404);
  }
});

test("wrong random part is refused", async () => {
  const { server } = await started();
  const page = await get(server.address, "/not-the-token/");
  expect(page.status).toBe(404);
  const events = await get(server.address, "/not-the-token/events");
  expect(events.status).toBe(404);
});

test("a bad report is refused", async () => {
  const { server, events } = await started();
  const { origin, token } = parts(server.address);
  const bad = await fetch(`${origin}/${token}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "started" }),
  });
  expect(bad.status).toBeGreaterThanOrEqual(400);
  expect(events).toEqual([]);
  const huge = await fetch(`${origin}/${token}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "started", play: "play-1", pad: "x".repeat(8_000) }),
  });
  expect(huge.status).toBeGreaterThanOrEqual(400);
  expect(events).toEqual([]);
});

test("a valid report reaches the player", async () => {
  const { server, events } = await started();
  const { origin, token } = parts(server.address);
  const answer = await fetch(`${origin}/${token}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "started", play: "play-1" }),
  });
  expect(answer.ok).toBe(true);
  expect(events).toEqual([{ type: "started", play: "play-1" }]);
});

test("commands sent before the page connects arrive once it does", async () => {
  const { server } = await started();
  server.sound.setVolume(40);
  server.sound.play(PLAY, VIDEO, 12, false);
  expect(server.page().aliveAt).toBeNull();
  const reading = readCalls(server.address, 2);
  await until(() => server.page().aliveAt !== null);
  const { calls } = await reading;
  expect(calls).toEqual([
    { call: "setVolume", percent: 40 },
    {
      call: "play",
      play: "play-1",
      videoId: VIDEO,
      fromSeconds: 12,
      isPaused: false,
    },
  ]);
});

test("a page that connects again is given the state wanted now, not old songs", async () => {
  const { server } = await started();
  const first = readCalls(server.address, 1);
  await until(() => server.page().aliveAt !== null);
  server.sound.play(PLAY, VIDEO, 0, false);
  server.sound.play(playId("play-2"), VIDEO, 3, true);
  server.sound.setVolume(25);
  await first;
  const second = await readCalls(server.address, 2);
  expect(second.calls).toEqual([
    { call: "setVolume", percent: 25 },
    {
      call: "play",
      play: "play-2",
      videoId: VIDEO,
      fromSeconds: 3,
      isPaused: true,
    },
  ]);
});

test("only the newest page counts", async () => {
  const { server } = await started();
  const first = await openEvents(server.address);
  await first.next(2);
  const second = await openEvents(server.address);
  await until(() => first.ended);
  server.sound.pause();
  const newest = await second.next(3);
  expect(newest.at(-1)).toEqual({ call: "pause" });
  expect(first.calls.at(-1)).toEqual({ call: "leave" });
  first.close();
  second.close();
});

test("the page is served with a referrer policy and YouTube as the only outside source", async () => {
  const { server } = await started();
  const page = await get(server.address, new URL(server.address).pathname);
  expect(page.status).toBe(200);
  expect(page.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  const html = await page.text();
  expect(html).toContain("480");
  expect(html).toContain("270");
  const outside = [...html.matchAll(/https?:\/\/[^"'>\s]+/g)].map((match) => match[0]);
  expect(outside).toEqual([]);
  const script = await get(server.address, `${new URL(server.address).pathname}sound-page.js`);
  const sources = [...(await script.text()).matchAll(/https?:\/\/[^"'>\s]+/g)];
  expect(sources.map((match) => match[0])).toEqual(["https://www.youtube.com/iframe_api"]);
});

test("a request that breaks off halfway does not end the player", async () => {
  const { server, events } = await started();
  const { url, token, host } = parts(server.address);
  const socket = connect(Number(url.port), "127.0.0.1");
  socket.on("error", () => undefined);
  await new Promise<void>((resolve) => {
    socket.write(
      `POST /${token}/report HTTP/1.1\r\nHost: ${host}\r\nContent-Length: 50\r\n\r\n{"type"`,
      () => resolve(),
    );
  });
  // Answered after the broken one arrived, so that one is being read by now.
  expect((await get(server.address, `/${token}/`)).status).toBe(200);
  socket.destroy();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect((await get(server.address, `/${token}/`)).status).toBe(200);
  expect(events).toEqual([]);
});

async function postAlive(address: string, isReady: boolean) {
  const { origin, token } = parts(address);
  return fetch(`${origin}/${token}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "alive", isReady }),
  });
}

test("a page that connects is alive and not ready", async () => {
  const nowMs = 1_000;
  const events: SoundEvent[] = [];
  const server = await startSoundServer(
    (event) => {
      events.push(event);
    },
    () => nowMs,
  );
  close = () => server.close();
  expect(server.page()).toEqual({ aliveAt: null, isReady: false });
  const reading = openEvents(server.address);
  await until(() => server.page().aliveAt !== null);
  expect(server.page()).toEqual({ aliveAt: 1_000, isReady: false });
  expect(events).toEqual([]);
  (await reading).close();
});

test("a page without a stream is not ready", async () => {
  const nowMs = 1_000;
  const events: SoundEvent[] = [];
  const server = await startSoundServer(
    (event) => {
      events.push(event);
    },
    () => nowMs,
  );
  close = () => server.close();
  const answer = await postAlive(server.address, true);
  expect(answer.status).toBe(204);
  expect(server.page()).toEqual({ aliveAt: null, isReady: false });
  expect(events).toEqual([]);
});

test("closing the stream makes the page not ready and keeps when it was last alive", async () => {
  let nowMs = 1_000;
  const events: SoundEvent[] = [];
  const server = await startSoundServer(
    (event) => {
      events.push(event);
    },
    () => nowMs,
  );
  close = () => server.close();
  const reading = await openEvents(server.address);
  await until(() => server.page().aliveAt !== null);
  nowMs = 2_500;
  expect((await postAlive(server.address, true)).status).toBe(204);
  expect(server.page()).toEqual({ aliveAt: 2_500, isReady: true });
  reading.close();
  await until(() => server.page().isReady === false);
  expect(server.page()).toEqual({ aliveAt: 2_500, isReady: false });
  nowMs = 4_000;
  const late = await postAlive(server.address, true);
  expect(late.status).toBe(204);
  expect(server.page()).toEqual({ aliveAt: 2_500, isReady: false });
  expect(events).toEqual([]);
});

test("an alive report moves the time and says whether it is ready", async () => {
  let nowMs = 1_000;
  const events: SoundEvent[] = [];
  const server = await startSoundServer(
    (event) => {
      events.push(event);
    },
    () => nowMs,
  );
  close = () => server.close();
  const reading = openEvents(server.address);
  await until(() => server.page().aliveAt !== null);
  nowMs = 2_500;
  const ready = await postAlive(server.address, true);
  expect(ready.ok).toBe(true);
  expect(server.page()).toEqual({ aliveAt: 2_500, isReady: true });
  nowMs = 4_000;
  const again = await postAlive(server.address, false);
  expect(again.ok).toBe(true);
  expect(server.page()).toEqual({ aliveAt: 4_000, isReady: false });
  expect(events).toEqual([]);
  (await reading).close();
});

test("closing the page also reaches one that connects later", async () => {
  const { server } = await started();
  const first = await openEvents(server.address);
  await first.next(2);
  server.closePage();
  expect((await first.next(3)).at(-1)).toEqual({ call: "close" });
  const later = await openEvents(server.address);
  expect((await later.next(1))[0]).toEqual({ call: "close" });
  first.close();
  later.close();
});
