import { playId } from "@lmq/core/domain/ids.ts";
import { PAIRING_CODE_LIFETIME_MS } from "@lmq/core/domain/limits.ts";
import { type FoundVideo, parseVideoId, type VideoId } from "@lmq/core/domain/song.ts";
import {
  CLOSED,
  KEEP_ALIVE,
  PLAYER_VERSION,
  PLAYER_VERSION_HEADER,
  parseMessage,
  reconnectDelay,
} from "@lmq/protocol/connection.ts";
import { FAILURE_REASONS, type FailureReason } from "@lmq/protocol/failure-reasons.ts";
import type { FromPlayer } from "@lmq/protocol/from-player.ts";
import { ToPlayer } from "@lmq/protocol/to-player.ts";
import type { AskedSong } from "./asked-song.ts";
import { NewestOnly } from "./newest-only.ts";
import { ReportOutbox } from "./report-outbox.ts";
import { socketUrl } from "./socket-url.ts";
import { type PlayReport, type Sound, type SoundEvent, Speaker } from "./speaker.ts";
import type { StopReason } from "./stop-reasons.ts";

export type LookUp = (videoId: VideoId) => Promise<FoundVideo | null>;
export type Search = (text: string) => Promise<FoundVideo[] | null>;
export type FindMix = (seed: VideoId) => Promise<readonly FoundVideo[] | null>;

export type PlayerHandle = {
  hear(event: SoundEvent): void;
  stop(): void;
};

export type CloudState =
  { type: "connecting" } | { type: "pairing"; code: string } | { type: "paired" };

export function connect(deps: {
  address: string;
  secret: string;
  sound: Sound;
  asked: AskedSong;
  lookUp: LookUp;
  search: Search;
  findMix: FindMix;
  renewAfterFailure: () => Promise<void>;
  now: () => number;
  later: (ms: number, run: () => void) => () => void;
  random: () => number;
  print: (text: string) => void;
  exit: (message: string, reason: StopReason) => void;
  onState?: (state: CloudState) => void;
}): PlayerHandle {
  const player = new CloudConnection(deps);
  return { hear: (event) => player.hear(event), stop: () => player.stop() };
}

class CloudConnection {
  readonly #deps: Parameters<typeof connect>[0];
  readonly #speaker: Speaker;
  readonly #outbox: ReportOutbox;
  #socket: WebSocket | null = null;
  #generation = 0;
  #attempt = 0;
  #room: string | null = null;
  #position = 0;
  #stopped = false;
  #cancelWait: (() => void) | null = null;
  #cancelPing: (() => void) | null = null;
  #cancelLost: (() => void) | null = null;
  #cancelCode: (() => void) | null = null;
  #heardAnswer = false;
  #saidUnreachable = false;
  #said: CloudState | null = null;
  readonly #mixes = new NewestOnly();
  #mixNumber = 0;

  constructor(deps: Parameters<typeof connect>[0]) {
    this.#deps = deps;
    this.#speaker = new Speaker({
      sound: deps.sound,
      report: (report) => this.#report(report),
      now: deps.now,
      later: deps.later,
      asked: deps.asked,
    });
    this.#outbox = new ReportOutbox({
      send: (message) => this.#send(message),
      later: deps.later,
    });
    this.#open();
  }

  hear(event: SoundEvent): void {
    this.#speaker.hear(event);
  }

  stop(): void {
    this.#stopped = true;
    this.#speaker.reportLastPosition();
    this.#leaveRoom();
    this.#cancelWait?.();
    this.#cancelWait = null;
    this.#dropSocket();
  }

  #open(): void {
    if (this.#stopped) return;
    this.#tell({ type: "connecting" });
    const generation = ++this.#generation;
    const socket = new WebSocket(socketUrl(this.#deps.address), {
      headers: {
        Authorization: `Bearer ${this.#deps.secret}`,
        [PLAYER_VERSION_HEADER]: String(PLAYER_VERSION),
      },
    });
    this.#socket = socket;
    socket.addEventListener("open", () => {
      if (generation !== this.#generation) return;
      this.#keepAlive();
    });
    socket.addEventListener("message", (event) => {
      if (generation !== this.#generation) return;
      this.#onMessage(event.data);
    });
    socket.addEventListener("close", (event) => {
      if (generation !== this.#generation) return;
      this.#onClose(event.code);
    });
    socket.addEventListener("error", () => undefined);
  }

  #onMessage(data: unknown): void {
    if (data === KEEP_ALIVE.answer) {
      this.#cancelLost?.();
      this.#cancelLost = null;
      // Only now has it lasted. A cloud that accepts and then closes must not be asked every second.
      this.#attempt = 0;
      return;
    }
    if (typeof data !== "string") return;
    const message = parseMessage(ToPlayer, data);
    if (message === null) return;
    if (message.type === "pairing-code") this.#pairing(message.code);
    else if (message.type === "waiting") {
      this.#leaveRoom();
      this.#paired();
    } else if (message.type === "reconnect") this.#reconnectNow();
    else if (message.type === "in-room") this.#enterRoom(message.room);
    else if (message.type === "playback") this.#playback(message);
    else if (message.type === "resolve") void this.#resolve(message.lookup, message.videoId);
    else if (message.type === "search") void this.#search(message.lookup, message.text);
    else if (message.type === "find-mix") this.#findMix(message.lookup, message.seed);
    else if (message.type === "room-ended") this.#ended();
    else if (message.type === "received") this.#outbox.received(message.report);
  }

  #pairing(code: string): void {
    this.#leaveRoom();
    this.#deps.print(`Pairing code: ${code}. Enter it at ${this.#deps.address}`);
    // Every code sent is new. The time it ends is on the cloud's clock, and this one may be wrong.
    this.#cancelCode = this.#deps.later(PAIRING_CODE_LIFETIME_MS, () =>
      this.#send({ type: "new-code" }),
    );
    this.#heardAnswer = true;
    this.#tell({ type: "pairing", code });
  }

  #paired(): void {
    this.#heardAnswer = true;
    this.#tell({ type: "paired" });
  }

  #leaveRoom(): void {
    this.#speaker.forget();
    this.#outbox.empty();
    this.#room = null;
    this.#mixes.dropWaiting();
    this.#mixNumber++;
    this.#cancelCode?.();
    this.#cancelCode = null;
  }

  #enterRoom(room: string): void {
    if (this.#room !== null && this.#room !== room) this.#leaveRoom();
    this.#room = room;
    this.#position = 0;
    this.#speaker.reconnected();
    this.#send({ type: "hello", held: helloHeld(this.#speaker.held) });
    this.#outbox.resend();
    this.#paired();
  }

  #playback(message: Extract<ToPlayer, { type: "playback" }>): void {
    const play = message.play === null ? null : brandedPlay(message.play);
    if (message.play !== null && play === null) return;
    this.#speaker.obey({ ...message, play });
  }

  async #resolve(lookup: string, videoId: string): Promise<void> {
    const room = this.#room;
    const id = parseVideoId(videoId);
    const found = id === null ? null : await this.#deps.lookUp(id).catch(() => null);
    this.#tellFound(room, lookup, found === null ? null : [found]);
  }

  async #search(lookup: string, text: string): Promise<void> {
    const room = this.#room;
    const found = await this.#deps.search(text).catch(() => null);
    this.#tellFound(room, lookup, found);
  }

  #findMix(lookup: string, seed: string): void {
    const number = ++this.#mixNumber;
    const room = this.#room;
    const id = parseVideoId(seed);
    this.#mixes.run(async () => {
      if (id === null) return this.#tellFound(room, lookup, null);
      const find = () => this.#deps.findMix(id).catch(() => null);
      const found = await find();
      if (found !== null) return this.#tellFound(room, lookup, found);
      // The next seed has its own deadline. Only the first try holds the slot.
      void this.#deps.renewAfterFailure().then(async () => {
        if (number === this.#mixNumber) this.#tellFound(room, lookup, await find());
      });
    });
  }

  #ended(): void {
    this.#leaveRoom();
    this.#reconnectNow();
  }

  #tellFound(room: string | null, lookup: string, videos: readonly FoundVideo[] | null): void {
    // Another room, or none, did not ask for this.
    if (this.#room !== room) return;
    this.#send({ type: "found", lookup, videos });
  }

  #onClose(code: number): void {
    this.#clearAlive();
    this.#socket = null;
    if (this.#stopped) return;
    if (code === CLOSED.replaced) {
      this.stop();
      this.#deps.exit("Another copy of this player has taken over.", "replaced");
      return;
    }
    if (code === CLOSED.outdated) {
      this.stop();
      this.#deps.exit("Update your player.", "outdated");
      return;
    }
    if (!this.#heardAnswer && !this.#saidUnreachable) {
      this.#saidUnreachable = true;
      this.#deps.print(`Cannot connect to ${this.#deps.address}. Trying again.`);
    }
    this.#retry();
  }

  #reconnectNow(): void {
    this.#dropSocket();
    this.#open();
  }

  #retry(): void {
    this.#tell({ type: "connecting" });
    const delay = reconnectDelay(this.#attempt, this.#deps.random());
    this.#attempt += 1;
    this.#cancelWait?.();
    this.#cancelWait = this.#deps.later(delay, () => this.#open());
  }

  #report(report: PlayReport): void {
    if (report.type === "position") this.#send({ ...report, number: ++this.#position });
    else this.#outbox.add(report);
  }

  #send(message: FromPlayer): void {
    if (this.#socket?.readyState !== WebSocket.OPEN) return;
    this.#socket.send(JSON.stringify(message));
  }

  #keepAlive(): void {
    this.#clearAlive();
    this.#cancelPing = this.#deps.later(KEEP_ALIVE.everyMs, () => this.#ping());
  }

  #ping(): void {
    if (this.#socket?.readyState !== WebSocket.OPEN) return;
    this.#socket.send(KEEP_ALIVE.ask);
    this.#cancelLost = this.#deps.later(KEEP_ALIVE.lostAfterMs, () => {
      this.#dropSocket();
      this.#retry();
    });
    this.#cancelPing = this.#deps.later(KEEP_ALIVE.everyMs, () => this.#ping());
  }

  #dropSocket(): void {
    this.#generation += 1;
    this.#clearAlive();
    const socket = this.#socket;
    this.#socket = null;
    if (socket !== null && socket.readyState === WebSocket.OPEN) socket.close(1000);
    else socket?.close();
  }

  #tell(state: CloudState): void {
    if (JSON.stringify(this.#said) === JSON.stringify(state)) return;
    this.#said = state;
    this.#deps.onState?.(state);
  }

  #clearAlive(): void {
    this.#cancelPing?.();
    this.#cancelPing = null;
    this.#cancelLost?.();
    this.#cancelLost = null;
  }
}

function helloHeld(held: Speaker["held"]): Extract<FromPlayer, { type: "hello" }>["held"] {
  if (held === null || held.state !== "failed") return held;
  return { ...held, why: failureReason(held.why) };
}

function failureReason(why: string): FailureReason {
  return FAILURE_REASONS.find((reason) => reason === why) ?? "The player had a problem";
}

function brandedPlay(play: { id: string; videoId: string; fromSeconds: number }) {
  const videoId = parseVideoId(play.videoId);
  if (videoId === null) return null;
  return { id: playId(play.id), videoId, fromSeconds: play.fromSeconds };
}
