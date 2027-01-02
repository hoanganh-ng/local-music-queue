import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { playId } from "@lmq/core/domain/ids.ts";
import type { VideoId } from "@lmq/core/domain/song.ts";
import { FAILURE_REASONS } from "@lmq/protocol/failure-reasons.ts";
import * as v from "valibot";
import type { Sound, SoundEvent } from "./speaker.ts";

const BODY_LIMIT = 4_096;
const HERE = dirname(fileURLToPath(import.meta.url));
const play = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
const reportShape = v.variant("type", [
  v.object({ type: v.literal("started"), play }),
  v.object({ type: v.literal("ended"), play }),
  v.object({ type: v.literal("failed"), play, why: v.picklist(FAILURE_REASONS) }),
  v.object({
    type: v.literal("position"),
    play,
    seconds: v.pipe(v.number(), v.minValue(0), v.maxValue(Number.MAX_SAFE_INTEGER)),
  }),
]);
const aliveShape = v.object({ type: v.literal("alive"), isReady: v.boolean() });

type Current = {
  play: string;
  videoId: VideoId;
  fromSeconds: number;
  isPaused: boolean;
};

export async function startSoundServer(
  onEvent: (event: SoundEvent) => void,
  now = () => performance.now(),
): Promise<{
  address: string;
  sound: Sound;
  page: () => { readonly aliveAt: number | null; readonly isReady: boolean };
  /** Closes the page's window, now or as soon as the page connects. */
  closePage(): void;
  close(): void;
}> {
  const token = randomBytes(32).toString("base64url");
  const state = new SoundState(onEvent, now);
  const server = createServer((request, response) => {
    request.on("error", () => undefined);
    response.on("error", () => undefined);
    // A page that goes away halfway through a request must not end the player.
    handle(request, response, token, portOf(server), state).catch(() => response.destroy());
  });
  server.on("clientError", (_error, socket) => {
    socket.destroy();
  });
  server.on("connection", (socket) => {
    socket.on("error", () => undefined);
  });
  await listen(server);
  const port = portOf(server);
  return {
    // By name: YouTube refuses most record company songs on a page whose address is a number.
    address: `http://localhost:${port}/${token}/`,
    sound: state.sound,
    page: () => state.page(),
    closePage: () => state.closePage(),
    close: () => {
      state.close();
      server.closeAllConnections();
      server.close();
    },
  };
}

class SoundState {
  readonly sound: Sound;
  readonly #onEvent: (event: SoundEvent) => void;
  readonly #now: () => number;
  #page: ServerResponse | null = null;
  #volume = 100;
  #current: Current | null = null;
  #isClosing = false;
  #aliveAt: number | null = null;
  #isReady = false;

  constructor(onEvent: (event: SoundEvent) => void, now: () => number) {
    this.#onEvent = onEvent;
    this.#now = now;
    this.sound = {
      play: (id, videoId, fromSeconds, isPaused) => {
        this.#current = { play: id, videoId, fromSeconds, isPaused };
        this.#send({ call: "play", play: id, videoId, fromSeconds, isPaused });
      },
      pause: () => {
        if (this.#current !== null) this.#current = { ...this.#current, isPaused: true };
        this.#send({ call: "pause" });
      },
      resume: () => {
        if (this.#current !== null) this.#current = { ...this.#current, isPaused: false };
        this.#send({ call: "resume" });
      },
      stop: () => {
        this.#current = null;
        this.#send({ call: "stop" });
      },
      setVolume: (percent) => {
        this.#volume = percent;
        this.#send({ call: "setVolume", percent });
      },
    };
  }

  page(): { readonly aliveAt: number | null; readonly isReady: boolean } {
    return { aliveAt: this.#aliveAt, isReady: this.#isReady };
  }

  heardAlive(isReady: boolean): void {
    // Without the command stream the page cannot play, so a report changes nothing.
    if (this.#page === null) return;
    this.#aliveAt = this.#now();
    this.#isReady = isReady;
  }

  closePage(): void {
    this.#isClosing = true;
    this.#send({ call: "close" });
  }

  attach(page: ServerResponse): void {
    const older = this.#page;
    // Told to leave, because a page that only loses its stream connects again.
    if (older !== null && !older.writableEnded) older.end(asEvent({ call: "leave" }));
    this.#page = page;
    // A new page is alive now, and not ready until it says so.
    this.#aliveAt = this.#now();
    this.#isReady = false;
    if (this.#isClosing) this.#send({ call: "close" });
    this.#send({ call: "setVolume", percent: this.#volume });
    if (this.#current === null) this.#send({ call: "stop" });
    else this.#send({ call: "play", ...this.#current });
    page.on("close", () => {
      if (this.#page !== page) return;
      this.#page = null;
      // The last alive time stays, so a short break is not yet silence.
      this.#isReady = false;
    });
  }

  hear(event: SoundEvent): void {
    this.#onEvent(event);
  }

  close(): void {
    this.#page?.end();
    this.#page = null;
  }

  #send(call: Record<string, unknown>): void {
    if (this.#page === null || this.#page.writableEnded) return;
    this.#page.write(asEvent(call));
  }
}

function asEvent(call: Record<string, unknown>): string {
  return `data: ${JSON.stringify(call)}\n\n`;
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  token: string,
  port: number,
  state: SoundState,
): Promise<void> {
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (request.headers.host !== `localhost:${port}`) return notFound(response);
  const path = request.url ?? "";
  const prefix = `/${token}`;
  if (path !== prefix && !path.startsWith(`${prefix}/`)) return notFound(response);
  const rest = path.slice(prefix.length) || "/";
  if (request.method === "GET" && (rest === "/" || rest === ""))
    return sendFile(response, "sound-page.html", "text/html; charset=utf-8");
  if (request.method === "GET" && rest === "/sound-page.js") {
    return sendFile(response, "sound-page.js", "text/javascript; charset=utf-8");
  }
  if (request.method === "GET" && rest === "/sound-page-rules.js") {
    return sendFile(response, "sound-page-rules.js", "text/javascript; charset=utf-8");
  }
  if (request.method === "GET" && rest === "/events") return openEvents(response, state);
  if (request.method === "POST" && rest === "/report") return readReport(request, response, state);
  notFound(response);
}

function openEvents(response: ServerResponse, state: SoundState): void {
  response.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  state.attach(response);
}

async function readReport(
  request: IncomingMessage,
  response: ServerResponse,
  state: SoundState,
): Promise<void> {
  const body = await readBody(request);
  if (body === null) {
    response.writeHead(413);
    response.end();
    return;
  }
  const alive = parseAlive(body);
  if (alive !== null) {
    // Alive stays here: it is not a SoundEvent and never reaches the speaker.
    state.heardAlive(alive);
    response.writeHead(204);
    response.end();
    return;
  }
  const parsed = parseReport(body);
  if (parsed === null) {
    response.writeHead(400);
    response.end();
    return;
  }
  state.hear(parsed);
  response.writeHead(204);
  response.end();
}

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > BODY_LIMIT) return null;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseAlive(body: string): boolean | null {
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = v.safeParse(aliveShape, input);
  return parsed.success ? parsed.output.isReady : null;
}

function parseReport(body: string): SoundEvent | null {
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = v.safeParse(reportShape, input);
  if (!parsed.success) return null;
  const report = parsed.output;
  if (report.type === "failed")
    return { type: "failed", play: playId(report.play), why: report.why };
  if (report.type === "position") {
    return { type: "position", play: playId(report.play), seconds: report.seconds };
  }
  return { type: report.type, play: playId(report.play) };
}

async function sendFile(response: ServerResponse, name: string, type: string): Promise<void> {
  const body = await readFile(join(HERE, name));
  response.writeHead(200, { "Content-Type": type });
  response.end(body);
}

function notFound(response: ServerResponse): void {
  response.writeHead(404);
  response.end();
}

function listen(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

function portOf(server: ReturnType<typeof createServer>): number {
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No port");
  return address.port;
}
