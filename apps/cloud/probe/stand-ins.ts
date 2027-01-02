import { randomBytes, randomUUID } from "node:crypto";
import { personId } from "@lmq/core/domain/ids.ts";
import {
  KEEP_ALIVE,
  PLAYER_VERSION,
  PLAYER_VERSION_HEADER,
  parseMessage,
} from "@lmq/protocol/connection.ts";
import type { FromPage } from "@lmq/protocol/from-page.ts";
import type { FromPlayer } from "@lmq/protocol/from-player.ts";
import { ToPage } from "@lmq/protocol/to-page.ts";
import { ToPlayer } from "@lmq/protocol/to-player.ts";
import * as v from "valibot";
import { sessionCookie } from "../src/session.ts";

/** What the probe itself sent and heard, to compare with Cloudflare's figures. */
export class Counts {
  readonly #counts = new Map<string, number>();

  add(name: string): void {
    this.#counts.set(name, (this.#counts.get(name) ?? 0) + 1);
  }

  get all(): Record<string, number> {
    return Object.fromEntries([...this.#counts].sort(([a], [b]) => a.localeCompare(b)));
  }
}

export type Site = { readonly address: string; readonly key: string; readonly counts: Counts };

class Line {
  readonly #socket: WebSocket;
  readonly #ping: NodeJS.Timeout;
  #isClosing = false;

  constructor(
    site: Site,
    who: "page" | "player",
    path: string,
    headers: Record<string, string>,
    hear: (text: string) => void,
  ) {
    const { counts } = site;
    this.#socket = new WebSocket(`${site.address.replace(/^http/, "ws")}${path}`, { headers });
    this.#ping = setInterval(() => this.#sendText(KEEP_ALIVE.ask, "ping"), KEEP_ALIVE.everyMs);
    this.#socket.addEventListener("open", () => counts.add(`${who} connected`));
    this.#socket.addEventListener("error", () => counts.add(`${who} connection error`));
    this.#socket.addEventListener("message", ({ data }) => {
      if (typeof data !== "string" || data === KEEP_ALIVE.answer) return;
      counts.add(`${who} heard`);
      hear(data);
    });
    this.#socket.addEventListener("close", ({ code }) => {
      clearInterval(this.#ping);
      if (!this.#isClosing) counts.add(`${who} was closed with ${code}`);
    });
    this.count = (name) => counts.add(`${who} sent ${name}`);
  }

  readonly count: (name: string) => void;

  send(message: FromPage | FromPlayer): void {
    this.#sendText(JSON.stringify(message), message.type);
  }

  close(): void {
    this.#isClosing = true;
    this.#socket.close();
  }

  #sendText(text: string, name: string): void {
    if (this.#socket.readyState !== WebSocket.OPEN) return;
    this.#socket.send(text);
    this.count(name);
  }
}

/** A person with the page open, doing what the real page does. */
export class StandInGuest {
  readonly #site: Site;
  readonly #name: string;
  #cookie = "";
  #room: string | null = null;
  #line: Line | null = null;
  #code: ((code: string) => void) | null = null;
  #isAdding = false;

  constructor(site: Site, name: string) {
    this.#site = site;
    this.#name = name;
  }

  async signIn(): Promise<void> {
    const profile = { id: personId(`probe-${this.#name}`), name: this.#name, picture: null };
    const session = { profile, expiresAt: Date.now() + 24 * 60 * 60_000 };
    this.#cookie = (await sessionCookie(session, this.#site.key)).split(";")[0] ?? "";
  }

  /** The first opening joins by the code. Later ones use the room that the browser remembers. */
  async open(code: string): Promise<void> {
    this.#line?.close();
    await this.#ask("GET", "/api/me");
    if (this.#room === null) this.#room = await this.#roomFrom("/api/join", { code });
    this.#connect(this.#room);
  }

  async startRoom(pairingCode: string): Promise<string> {
    const paired = await this.#ask("POST", "/api/pair", { code: pairingCode });
    const { pairing } = v.parse(v.object({ pairing: v.string() }), paired);
    this.#room = await this.#roomFrom("/api/rooms", { pairing, wakes: null, sleeps: null });
    const code = new Promise<string>((resolve) => {
      this.#code = resolve;
    });
    this.#connect(this.#room);
    return code;
  }

  /** Looks a link up and adds what is found. */
  add(videoId: string): void {
    this.#isAdding = true;
    const text = `https://www.youtube.com/watch?v=${videoId}`;
    this.#line?.send({ type: "find", command: randomUUID(), turn: 1, text });
  }

  endRoom(): void {
    this.#line?.send({ type: "end-room", command: randomUUID(), turn: 1 });
  }

  leave(): void {
    this.#line?.close();
  }

  #connect(room: string): void {
    const path = `/api/rooms/${encodeURIComponent(room)}/page?deliberate=1`;
    const headers = { Cookie: this.#cookie, Origin: this.#site.address };
    const line = new Line(this.#site, "page", path, headers, (text) => {
      const message = parseMessage(ToPage, text);
      if (message?.type === "room") this.#code?.(message.view.code);
      else if (message?.type === "results") {
        const [video] = message.videos;
        // The room shows the last results again on every opening. A person adds a song once.
        if (video === undefined || !this.#isAdding) return;
        this.#isAdding = false;
        const { videoId } = video;
        line.send({
          type: "add-song",
          turn: 1,
          command: randomUUID(),
          lookup: message.lookup,
          videoId,
        });
      } else if (message?.type === "answer" && message.refused !== null) {
        this.#site.counts.add(`refused: ${message.refused}`);
      } else if (message?.type === "lookup-failed") this.#site.counts.add("lookup failed");
    });
    this.#line = line;
  }

  async #roomFrom(path: string, body: object): Promise<string> {
    return v.parse(v.object({ room: v.string() }), await this.#ask("POST", path, body)).room;
  }

  async #ask(method: "GET" | "POST", path: string, body?: object): Promise<unknown> {
    const { address, counts } = this.#site;
    counts.add(`${method} ${path}`);
    const response = await fetch(`${address}${path}`, {
      method,
      headers: { Cookie: this.#cookie, Origin: address },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`);
    return response.json();
  }
}

/** The player without `yt-dlp` and without sound: it finds every video and plays it for a set time. */
export class StandInPlayer {
  readonly pairingCode: Promise<string>;
  readonly #site: Site;
  readonly #songMs: number;
  readonly #secret = randomBytes(32).toString("base64url");
  #tellCode: (code: string) => void = () => undefined;
  #line: Line | null = null;
  #report = 0;
  #playing: { id: string; since: number; end: NodeJS.Timeout } | null = null;

  constructor(site: Site, songMs: number) {
    this.#site = site;
    this.#songMs = songMs;
    this.pairingCode = new Promise((resolve) => {
      this.#tellCode = resolve;
    });
  }

  connect(): void {
    this.#line?.close();
    const headers = {
      Authorization: `Bearer ${this.#secret}`,
      [PLAYER_VERSION_HEADER]: String(PLAYER_VERSION),
    };
    this.#line = new Line(this.#site, "player", "/api/player", headers, (text) => {
      const message = parseMessage(ToPlayer, text);
      if (message !== null) this.#hear(message);
    });
  }

  leave(): void {
    clearTimeout(this.#playing?.end);
    this.#line?.close();
  }

  #hear(message: ToPlayer): void {
    if (message.type === "pairing-code") this.#tellCode(message.code);
    else if (message.type === "reconnect") this.connect();
    else if (message.type === "in-room") this.#hello();
    else if (message.type === "resolve") {
      const { lookup, videoId } = message;
      const about = { title: "A song of ordinary length", channel: "A channel" };
      const video = { videoId, ...about, durationSeconds: this.#songMs / 1_000, isLive: false };
      this.#line?.send({ type: "found", lookup, videos: [video] });
    } else if (message.type === "playback") this.#play(message.play?.id ?? null);
  }

  #hello(): void {
    const playing = this.#playing;
    const held =
      playing === null
        ? null
        : {
            state: "sounding" as const,
            play: playing.id,
            atSeconds: (Date.now() - playing.since) / 1_000,
          };
    this.#line?.send({ type: "hello", held });
  }

  #play(id: string | null): void {
    if (id === (this.#playing?.id ?? null)) return;
    clearTimeout(this.#playing?.end);
    this.#playing = null;
    if (id === null) return;
    this.#tell("started", id);
    const end = setTimeout(() => {
      this.#playing = null;
      this.#tell("ended", id);
    }, this.#songMs);
    this.#playing = { id, since: Date.now(), end };
  }

  #tell(type: "started" | "ended", play: string): void {
    this.#report += 1;
    this.#line?.send({ type, report: this.#report, play });
  }
}
