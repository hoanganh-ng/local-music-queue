import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCode } from "@lmq/core/domain/code.ts";
import {
  connectionId,
  entryId,
  pairingId,
  personId,
  playId,
  roomId,
} from "@lmq/core/domain/ids.ts";
import { Room } from "@lmq/core/domain/room.ts";
import { type FoundVideo, parseVideoId, type VideoId } from "@lmq/core/domain/song.ts";
import { RoomWork } from "@lmq/core/usecases/room-work.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import { FromPlayer } from "@lmq/protocol/from-player.ts";
import type { ToPlayer } from "@lmq/protocol/to-player.ts";
import { afterEach, expect, test } from "vitest";
import { AskedSong } from "../src/asked-song.ts";
import { connect, type LookUp } from "../src/cloud-connection.ts";
import type { Sound } from "../src/speaker.ts";
import { YtDlpRenewal } from "../src/yt-dlp-renewal.ts";
import { Clock } from "./clock.ts";
import { type StandIn, type StandInSocket, startStandIn, until } from "./stand-in-server.ts";

const SECRET = "A".repeat(43);
const parsedVideo = parseVideoId("A1b2C3d4E_5");
if (parsedVideo === null) throw new Error("Bad fixture video");
const VIDEO = parsedVideo;

let server: StandIn | undefined;
const stops: (() => void)[] = [];
const folders: string[] = [];

afterEach(async () => {
  for (const stop of stops.splice(0)) stop();
  await server?.close();
  server = undefined;
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true });
  }
});

function asked(): AskedSong {
  const folder = mkdtempSync(join(tmpdir(), "lmq-asked-"));
  folders.push(folder);
  return new AskedSong(folder);
}

function soundStandIn() {
  const calls: string[] = [];
  const sound: Sound = {
    play: (play) => {
      calls.push(`play ${play}`);
    },
    pause: () => {
      calls.push("pause");
    },
    resume: () => {
      calls.push("resume");
    },
    stop: () => {
      calls.push("stop");
    },
    setVolume: () => undefined,
  };
  return { sound, calls };
}

function startPlayer(options: {
  sound: Sound;
  printed: string[];
  exited: string[];
  clock?: Clock;
  secret?: string;
  lookUp?: LookUp;
  search?: (text: string) => Promise<FoundVideo[] | null>;
  findMix?: (seed: VideoId) => Promise<readonly FoundVideo[] | null>;
  renewAfterFailure?: () => Promise<void>;
}) {
  const clock = options.clock ?? new Clock();
  if (server === undefined) throw new Error("No server");
  const player = connect({
    address: server.address,
    secret: options.secret ?? SECRET,
    sound: options.sound,
    asked: asked(),
    lookUp: options.lookUp ?? (async () => null),
    search: options.search ?? (async () => null),
    findMix: options.findMix ?? (async () => null),
    renewAfterFailure: options.renewAfterFailure ?? (async () => undefined),
    now: clock.now,
    later: clock.later,
    random: () => 0,
    print: (text) => {
      options.printed.push(text);
    },
    exit: (message) => {
      options.exited.push(message);
    },
  });
  stops.push(() => player.stop());
  return { player, clock };
}

function send(socket: StandInSocket, message: ToPlayer): void {
  socket.send(JSON.stringify(message));
}

function messages(socket: StandInSocket) {
  return socket.received.flatMap((text) => {
    const parsed = parseMessage(FromPlayer, text);
    return parsed === null ? [] : [parsed];
  });
}

async function openRoom(socket: StandInSocket, room = "room-1"): Promise<void> {
  send(socket, { type: "in-room", room });
  await until(() => messages(socket).some((message) => message.type === "hello"));
}

async function playSong(socket: StandInSocket, play = "play-1"): Promise<void> {
  send(socket, {
    type: "playback",
    number: 1,
    play: { id: play, videoId: VIDEO, fromSeconds: 0 },
    isPaused: false,
    volume: 100,
  });
}

test("the room ends and the music stops", async () => {
  server = await startStandIn();
  const { sound, calls } = soundStandIn();
  const printed: string[] = [];
  const exited: string[] = [];
  const { player } = startPlayer({ sound, printed, exited });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const socket = server.sockets[0];
  if (socket === undefined) throw new Error("No socket");
  await openRoom(socket);
  await playSong(socket);
  await until(() => calls.some((call) => call.startsWith("play ")));
  player.hear({ type: "started", play: playId("play-1") });
  send(socket, { type: "room-ended" });
  await until(() => calls.includes("stop"));
  expect(calls).toContain("stop");
});

test("the room ended while away and waiting stops the music", async () => {
  server = await startStandIn();
  const { sound, calls } = soundStandIn();
  const { player, clock } = startPlayer({ sound, printed: [], exited: [] });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const first = server.sockets[0];
  if (first === undefined) throw new Error("No socket");
  await openRoom(first);
  await playSong(first);
  await until(() => calls.some((call) => call.startsWith("play ")));
  player.hear({ type: "started", play: playId("play-1") });
  first.drop();
  await until(() => clock.nextIn === 1_000);
  clock.advance(1_000);
  await until(() => (server?.sockets.length ?? 0) === 2);
  const second = server.sockets[1];
  if (second === undefined) throw new Error("No second socket");
  send(second, { type: "waiting" });
  await until(() => calls.includes("stop"));
  expect(calls).toContain("stop");
});

test("a lost connection keeps the music and hello holds the play", async () => {
  server = await startStandIn();
  const { sound, calls } = soundStandIn();
  const { player, clock } = startPlayer({ sound, printed: [], exited: [] });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const first = server.sockets[0];
  if (first === undefined) throw new Error("No socket");
  await openRoom(first);
  await playSong(first);
  await until(() => calls.some((call) => call.startsWith("play ")));
  player.hear({ type: "started", play: playId("play-1") });
  first.drop();
  expect(calls).not.toContain("stop");
  await until(() => clock.nextIn === 1_000);
  clock.advance(1_000);
  await until(() => (server?.sockets.length ?? 0) === 2);
  const second = server.sockets[1];
  if (second === undefined) throw new Error("No second socket");
  await openRoom(second);
  expect(messages(second).find((message) => message.type === "hello")).toEqual({
    type: "hello",
    held: { play: "play-1", state: "sounding", atSeconds: 1 },
  });
  expect(calls).not.toContain("stop");
});

test("an ended song's report is repeated with the number it had before", async () => {
  server = await startStandIn();
  const { sound, calls } = soundStandIn();
  const { player, clock } = startPlayer({ sound, printed: [], exited: [] });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const first = server.sockets[0];
  if (first === undefined) throw new Error("No socket");
  await openRoom(first);
  await playSong(first);
  await until(() => calls.some((call) => call.startsWith("play ")));
  player.hear({ type: "started", play: playId("play-1") });
  await until(() => messages(first).some((message) => message.type === "started"));
  const started = messages(first).find((message) => message.type === "started");
  if (started?.type !== "started") throw new Error("No started");
  send(first, { type: "received", report: started.report });
  first.drop();
  player.hear({ type: "ended", play: playId("play-1") });
  await until(() => clock.nextIn === 1_000);
  clock.advance(1_000);
  await until(() => (server?.sockets.length ?? 0) === 2);
  const second = server.sockets[1];
  if (second === undefined) throw new Error("No second socket");
  await openRoom(second);
  await until(() => messages(second).some((message) => message.type === "ended"));
  const ended = messages(second).filter((message) => message.type === "ended");
  expect(ended).toEqual([{ type: "ended", report: 2, play: "play-1" }]);
  send(second, { type: "received", report: 2 });
  send(second, {
    type: "playback",
    number: 2,
    play: { id: "play-2", videoId: VIDEO, fromSeconds: 0 },
    isPaused: false,
    volume: 100,
  });
  await until(() => calls.includes("play play-2"));
  clock.advance(5_000);
  expect(messages(second).filter((message) => message.type === "ended")).toHaveLength(1);
});

async function stopAfterSilence() {
  server = await startStandIn();
  const { sound, calls } = soundStandIn();
  const { player, clock } = startPlayer({ sound, printed: [], exited: [] });
  const socket = await connected();
  await openRoom(socket);
  const play = playId("play-1");
  await playSong(socket, play);
  await until(() => calls.includes("play play-1"));
  player.hear({ type: "started", play });
  await until(() => messages(socket).some((message) => message.type === "started"));
  send(socket, { type: "received", report: 1 });
  await until(() => clock.nextIn === 60_000);
  clock.advance(5_000);
  player.hear({ type: "position", play, seconds: 5 });
  clock.advance(30_000);
  expect(messages(socket).some((message) => message.type === "position")).toBe(false);
  player.stop();
  await until(() => socket.closed);
  const positions = messages(socket).filter((message) => message.type === "position");
  return { clock, play, positions };
}

test("stopping sends one measured position before closing the socket", async () => {
  const { play, positions } = await stopAfterSilence();
  expect(positions).toEqual([{ type: "position", play, seconds: 5, number: 1 }]);
});

test("after a freeze with 20 seconds left the room resumes at the measured position", async () => {
  const { clock, play, positions } = await stopAfterSilence();
  const code = parseCode("ABC234", 6);
  if (!code) throw new Error("Bad room code");
  const ownerId = personId("owner");
  const room = Room.open({ id: roomId("room-1"), code, ownerId, now: 0 });
  const song = { videoId: VIDEO, title: "Song", channel: "Artist", durationSeconds: 25 };
  room.addSong({ entryId: entryId("first"), song, by: ownerId });
  room.startNext(play, 0);
  room.reportStarted(play, 0);
  for (const report of positions)
    room.reportPosition(playId(report.play), report.seconds, clock.now());
  room.playerLost(clock.now());
  clock.advance(5_000);
  room.playerReturned(null, clock.now());
  const work = new RoomWork(
    {
      room: room.toSnapshot(),
      pairing: pairingId("pair"),
      player: connectionId("new"),
      hasHadPlayer: true,
      commandNumber: 1,
      lookupCount: 0,
      positionReport: 0,
      logCount: 0,
      lookups: [],
      results: [],
      askedAt: [],
      commands: [],
      isClosing: false,
    },
    clock.now(),
    () => "next",
  );
  work.commandPlayer();
  const command = work.finish([]).outgoing.find(({ message }) => message.type === "playback");
  expect(command?.message).toMatchObject({ play: { id: play, fromSeconds: 5 } });
});

test("the first position report on a new connection has number 1", async () => {
  server = await startStandIn();
  const { sound, calls } = soundStandIn();
  const { player, clock } = startPlayer({ sound, printed: [], exited: [] });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const first = server.sockets[0];
  if (first === undefined) throw new Error("No socket");
  await openRoom(first);
  await playSong(first);
  await until(() => calls.some((call) => call.startsWith("play ")));
  player.hear({ type: "started", play: playId("play-1") });
  clock.advance(5_000);
  player.hear({ type: "position", play: playId("play-1"), seconds: 0 });
  await until(() => messages(first).some((message) => message.type === "position"));
  expect(messages(first).find((message) => message.type === "position")).toMatchObject({
    number: 1,
  });
  first.drop();
  await until(() => clock.nextIn === 1_000);
  clock.advance(1_000);
  await until(() => (server?.sockets.length ?? 0) === 2);
  const second = server.sockets[1];
  if (second === undefined) throw new Error("No second socket");
  await openRoom(second);
  send(second, {
    type: "playback",
    number: 2,
    play: { id: "play-1", videoId: VIDEO, fromSeconds: 0 },
    isPaused: false,
    volume: 100,
  });
  clock.advance(5_000);
  player.hear({ type: "position", play: playId("play-1"), seconds: 0 });
  await until(() => messages(second).some((message) => message.type === "position"));
  expect(messages(second).find((message) => message.type === "position")).toMatchObject({
    number: 1,
  });
});

test("two copies: the older exits and the newer stays connected", async () => {
  server = await startStandIn();
  const firstSound = soundStandIn();
  const secondSound = soundStandIn();
  const firstExit: string[] = [];
  const secondExit: string[] = [];
  startPlayer({ sound: firstSound.sound, printed: [], exited: firstExit });
  await until(() => (server?.sockets.length ?? 0) === 1);
  startPlayer({ sound: secondSound.sound, printed: [], exited: secondExit });
  await until(() => firstExit.length === 1);
  expect(firstExit).toEqual(["Another copy of this player has taken over."]);
  expect(secondExit).toEqual([]);
  expect(server.sockets).toHaveLength(2);
});

test("an outdated version ends the program, while a refused connection is tried again", async () => {
  server = await startStandIn();
  server.outdated = true;
  const exited: string[] = [];
  startPlayer({ sound: soundStandIn().sound, printed: [], exited });
  await until(() => exited.length === 1);
  expect(exited).toEqual(["Update your player."]);

  for (const stop of stops.splice(0)) stop();
  await server.close();
  server = await startStandIn();
  server.refuse = 401;
  const retried: string[] = [];
  const again = startPlayer({ sound: soundStandIn().sound, printed: [], exited: retried });
  await until(() => again.clock.nextIn === 1_000);
  expect(retried).toEqual([]);
  server.refuse = null;
  again.clock.advance(1_000);
  await until(() => (server?.sockets.length ?? 0) === 1);
  expect(retried).toEqual([]);
});

test("the secret appears in no output", async () => {
  server = await startStandIn();
  const printed: string[] = [];
  const exited: string[] = [];
  startPlayer({ sound: soundStandIn().sound, printed, exited });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const socket = server.sockets[0];
  if (socket === undefined) throw new Error("No socket");
  send(socket, { type: "pairing-code", code: "ABC23467", expiresAt: 600_000 });
  await until(() => printed.length > 0);
  const output = [...printed, ...exited].join("\n");
  expect(output).toContain("ABC23467");
  expect(output).toContain(server.address);
  expect(output).not.toContain(SECRET);
  expect(socket.headers.authorization).toBe(`Bearer ${SECRET}`);
});

async function connected(count = 1): Promise<StandInSocket> {
  await until(() => (server?.sockets.length ?? 0) === count);
  const socket = server?.sockets[count - 1];
  if (socket === undefined) throw new Error("No socket");
  return socket;
}

test("a different room than before stops the music", async () => {
  server = await startStandIn();
  const { sound, calls } = soundStandIn();
  const { clock } = startPlayer({ sound, printed: [], exited: [] });
  const first = await connected();
  await openRoom(first);
  await playSong(first);
  await until(() => calls.includes("play play-1"));
  first.drop();
  await until(() => clock.nextIn === 1_000);
  clock.advance(1_000);
  const second = await connected(2);
  await openRoom(second, "room-2");
  expect(calls.at(-1)).toBe("stop");
  expect(messages(second)).toEqual([{ type: "hello", held: null }]);
  await playSong(second, "play-2");
  await until(() => calls.includes("play play-2"));
});

test("told to reconnect, it does so at once", async () => {
  server = await startStandIn();
  startPlayer({ sound: soundStandIn().sound, printed: [], exited: [] });
  const waiting = await connected();
  send(waiting, { type: "waiting" });
  send(waiting, { type: "reconnect" });
  await openRoom(await connected(2));
});

test("a cloud that accepts and then closes is asked less and less often", async () => {
  server = await startStandIn();
  const { clock } = startPlayer({ sound: soundStandIn().sound, printed: [], exited: [] });
  for (const [index, delay] of [1_000, 1_000, 2_000, 4_000].entries()) {
    (await connected(index + 1)).close(1011);
    await until(() => clock.nextIn === delay);
    clock.advance(delay);
  }
  const lasting = await connected(5);
  await until(() => clock.nextIn === 60_000);
  clock.advance(60_000);
  await until(() => lasting.received.includes("ping") && clock.nextIn === 60_000);
  lasting.close(1011);
  await until(() => clock.nextIn === 1_000);
});

test("a connection that no longer answers is replaced", async () => {
  server = await startStandIn();
  const { clock } = startPlayer({ sound: soundStandIn().sound, printed: [], exited: [] });
  const silent = await connected();
  server.isSilent = true;
  await until(() => clock.nextIn === 60_000);
  clock.advance(60_000);
  await until(() => silent.received.includes("ping"));
  clock.advance(10_000);
  expect(clock.nextIn).toBe(1_000);
  clock.advance(1_000);
  await connected(2);
});

test("a new pairing code is asked for after ten minutes, whatever this machine's clock says", async () => {
  server = await startStandIn();
  const printed: string[] = [];
  const { clock } = startPlayer({ sound: soundStandIn().sound, printed, exited: [] });
  const socket = await connected();
  send(socket, { type: "pairing-code", code: "ABC23467", expiresAt: 0 });
  await until(() => printed.length === 1);
  // In steps, because a connection must answer in between.
  for (let minute = 1; minute <= 10; minute++) {
    expect(messages(socket)).toEqual([]);
    clock.advance(60_000);
    await until(() => clock.nextIn >= 50_000);
  }
  await until(() => messages(socket).length === 1);
  expect(messages(socket)).toEqual([{ type: "new-code" }]);
});

test("tells connecting, the pairing code and paired, and connecting again after a loss", async () => {
  server = await startStandIn();
  const states: unknown[] = [];
  const clock = new Clock();
  const player = connect({
    address: server.address,
    secret: SECRET,
    sound: soundStandIn().sound,
    asked: asked(),
    lookUp: async () => null,
    search: async () => null,
    findMix: async () => null,
    renewAfterFailure: async () => undefined,
    now: clock.now,
    later: clock.later,
    random: () => 0,
    print: () => undefined,
    exit: () => undefined,
    onState: (state) => {
      states.push(state);
    },
  });
  stops.push(() => player.stop());
  await until(() => states.length >= 1);
  expect(states[0]).toEqual({ type: "connecting" });
  const socket = await connected();
  send(socket, { type: "pairing-code", code: "ABC23467", expiresAt: 1 });
  await until(() => states.some((state) => (state as { type: string }).type === "pairing"));
  expect(states).toContainEqual({ type: "pairing", code: "ABC23467" });
  send(socket, { type: "waiting" });
  await until(() => states.some((state) => (state as { type: string }).type === "paired"));
  expect(states).toContainEqual({ type: "paired" });
  socket.drop();
  await until(() => (states.at(-1) as { type?: string } | undefined)?.type === "connecting");
  expect(states.at(-1)).toEqual({ type: "connecting" });
  const connectingAfterLoss = states.filter(
    (state) => (state as { type: string }).type === "connecting",
  ).length;
  await until(() => clock.nextIn === 1_000);
  clock.advance(1_000);
  const again = await connected(2);
  expect(states.filter((state) => (state as { type: string }).type === "connecting").length).toBe(
    connectingAfterLoss,
  );
  send(again, { type: "waiting" });
  await until(() => states.some((state) => (state as { type: string }).type === "paired"));
  server.isSilent = true;
  await until(() => clock.nextIn === 60_000);
  clock.advance(60_000);
  await until(() => again.received.includes("ping"));
  clock.advance(10_000);
  await until(() => (states.at(-1) as { type?: string } | undefined)?.type === "connecting");
  expect(states.at(-1)).toEqual({ type: "connecting" });
  expect(clock.nextIn).toBe(1_000);
});

test("a lookup is answered with what was found, or with nothing when it breaks", async () => {
  server = await startStandIn();
  const found = { videoId: VIDEO, title: "A", channel: "B", durationSeconds: 9, isLive: false };
  let isBroken = false;
  startPlayer({
    sound: soundStandIn().sound,
    printed: [],
    exited: [],
    lookUp: async () => {
      if (isBroken) throw new Error("Broken");
      return found;
    },
  });
  const socket = await connected();
  await openRoom(socket);
  send(socket, { type: "resolve", lookup: "one", videoId: VIDEO });
  await until(() => messages(socket).length === 2);
  isBroken = true;
  send(socket, { type: "resolve", lookup: "two", videoId: VIDEO });
  await until(() => messages(socket).length === 3);
  expect(messages(socket).slice(1)).toEqual([
    { type: "found", lookup: "one", videos: [found] },
    { type: "found", lookup: "two", videos: null },
  ]);
});

test("a player that cannot connect says so once", async () => {
  server = await startStandIn();
  const printed: string[] = [];
  const { clock } = startPlayer({ sound: soundStandIn().sound, printed, exited: [] });
  for (const number of [1, 2]) {
    await until(() => (server?.sockets.length ?? 0) === number);
    server.sockets[number - 1]?.drop();
    await until(() => clock.nextIn === 1_000);
    clock.advance(1_000);
  }
  expect(printed).toEqual([`Cannot connect to ${server.address}. Trying again.`]);
});

test("a search is answered with what search found", async () => {
  server = await startStandIn();
  const found = { videoId: VIDEO, title: "A", channel: "B", durationSeconds: 9, isLive: false };
  let asked = "";
  startPlayer({
    sound: soundStandIn().sound,
    printed: [],
    exited: [],
    search: async (text) => {
      asked = text;
      return [found];
    },
  });
  const socket = await connected();
  await openRoom(socket);
  send(socket, { type: "search", lookup: "one", text: "sơn tùng" });
  await until(() => messages(socket).length === 2);
  expect(asked).toBe("sơn tùng");
  expect(messages(socket).slice(1)).toEqual([{ type: "found", lookup: "one", videos: [found] }]);
});

test("a search that finishes after the room has changed is not sent anywhere", async () => {
  server = await startStandIn();
  let finish: (videos: FoundVideo[] | null) => void = () => undefined;
  let started = false;
  startPlayer({
    sound: soundStandIn().sound,
    printed: [],
    exited: [],
    search: () => {
      started = true;
      return new Promise((resolve) => (finish = resolve));
    },
  });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const first = server.sockets[0];
  if (first === undefined) throw new Error("No socket");
  await openRoom(first);
  send(first, { type: "search", lookup: "lookup-1", text: "a song" });
  await until(() => started);
  send(first, { type: "room-ended" });
  await until(() => (server?.sockets.length ?? 0) === 2);
  const second = server.sockets[1];
  if (second === undefined) throw new Error("No second socket");
  send(second, { type: "waiting" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  finish([]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(messages(second)).toEqual([]);
});

test("a mix is answered with what was found", async () => {
  server = await startStandIn();
  const found = { videoId: VIDEO, title: "A", channel: "B", durationSeconds: 9, isLive: false };
  let asked: VideoId | undefined;
  startPlayer({
    sound: soundStandIn().sound,
    printed: [],
    exited: [],
    findMix: async (seed) => {
      asked = seed;
      return [found];
    },
  });
  const socket = await connected();
  await openRoom(socket);
  send(socket, { type: "find-mix", lookup: "mix-1", seed: VIDEO });
  await until(() => messages(socket).length === 2);
  expect(asked).toBe(VIDEO);
  expect(messages(socket).slice(1)).toEqual([{ type: "found", lookup: "mix-1", videos: [found] }]);
});

test("a mix that fails is answered with null", async () => {
  server = await startStandIn();
  let asked = false;
  startPlayer({
    sound: soundStandIn().sound,
    printed: [],
    exited: [],
    findMix: async () => {
      asked = true;
      return null;
    },
  });
  const socket = await connected();
  await openRoom(socket);
  send(socket, { type: "find-mix", lookup: "mix-1", seed: VIDEO });
  await until(() => messages(socket).length === 2);
  expect(asked).toBe(true);
  expect(messages(socket).slice(1)).toEqual([{ type: "found", lookup: "mix-1", videos: null }]);
});

async function slowMix() {
  server = await startStandIn();
  const { sound, calls } = soundStandIn();
  const clock = new Clock();
  const attempts: [VideoId, number][] = [];
  const folder = mkdtempSync(join(tmpdir(), "lmq-mix-"));
  folders.push(folder);
  let finished = false;
  const renewal = new YtDlpRenewal({
    path: join(folder, "yt-dlp"),
    now: clock.now,
    later: clock.later,
    fetch: () =>
      new Promise((resolve) => {
        clock.later(12_000, () => resolve(new Response(null, { status: 503 })));
      }),
    runs: async () => false,
    print: () => {
      finished = true;
    },
  });
  const find = async (seed: VideoId) => {
    attempts.push([seed, clock.now()]);
    if (seed !== VIDEO) return [];
    await new Promise<void>((resolve) => clock.later(12_000, resolve));
    return attempts.length === 1 ? null : [];
  };
  startPlayer({
    sound,
    printed: [],
    exited: [],
    clock,
    findMix: find,
    renewAfterFailure: () => renewal.afterFailure(),
  });
  const socket = await connected();
  await openRoom(socket);
  send(socket, { type: "find-mix", lookup: "first", seed: VIDEO });
  await until(() => attempts.length === 1);
  clock.advance(12_000);
  await until(() => clock.nextIn === 10_000);
  clock.advance(3_000);
  const finishRenewal = async () => {
    clock.advance(24_000 - clock.now());
    await until(() => finished);
  };
  return { socket, attempts, calls, clock, finishRenewal };
}

test("a newer mix starts at 15 seconds and supersedes the first seed's retry", async () => {
  const { socket, attempts, finishRenewal } = await slowMix();
  const second = "B2c3D4e5F_6";
  send(socket, { type: "find-mix", lookup: "second", seed: second });
  await until(() => messages(socket).some((m) => m.type === "found" && m.lookup === "second"));
  await finishRenewal();
  expect(attempts).toEqual([
    [VIDEO, 0],
    [second, 15_000],
  ]);
  expect(messages(socket)).toContainEqual({ type: "found", lookup: "second", videos: [] });
});

test("a mix without a newer request is tried once more after the renewal wait", async () => {
  const { socket, attempts, clock, finishRenewal } = await slowMix();
  clock.advance(7_000);
  await until(() => attempts.length === 2);
  await finishRenewal();
  clock.advance(10_000);
  await until(() => messages(socket).some((m) => m.type === "found"));
  expect(attempts).toEqual([
    [VIDEO, 0],
    [VIDEO, 22_000],
  ]);
  expect(messages(socket).at(-1)).toEqual({ type: "found", lookup: "first", videos: [] });
});

test("a newer mix starts while the previous seed's second try is running", async () => {
  const { socket, attempts, clock, finishRenewal } = await slowMix();
  clock.advance(7_000);
  await until(() => attempts.length === 2);
  await finishRenewal();
  const second = "B2c3D4e5F_6";
  send(socket, { type: "find-mix", lookup: "second", seed: second });
  await until(() => messages(socket).some((m) => m.type === "found" && m.lookup === "second"));
  expect(attempts.at(-1)).toEqual([second, 24_000]);
  clock.advance(10_000);
});

test("a mix is not retried after leaving the room during renewal", async () => {
  const { socket, attempts, calls, finishRenewal } = await slowMix();
  send(socket, { type: "waiting" });
  await until(() => calls.includes("stop"));
  await finishRenewal();
  expect(attempts).toEqual([[VIDEO, 0]]);
});

test("one mix is looked for at a time, and the newest waiting one comes next", async () => {
  server = await startStandIn();
  const second = parseVideoId("B2c3D4e5F_6");
  const third = parseVideoId("C3d4E5f6G_7");
  if (second === null || third === null) throw new Error("Bad fixture video");
  const found = { videoId: VIDEO, title: "A", channel: "B", durationSeconds: 9, isLive: false };
  const started: VideoId[] = [];
  const finish: ((videos: readonly FoundVideo[] | null) => void)[] = [];
  startPlayer({
    sound: soundStandIn().sound,
    printed: [],
    exited: [],
    findMix: (seed) => {
      started.push(seed);
      return new Promise((resolve) => finish.push(resolve));
    },
  });
  const socket = await connected();
  await openRoom(socket);
  send(socket, { type: "find-mix", lookup: "mix-1", seed: VIDEO });
  await until(() => started.length === 1);
  send(socket, { type: "find-mix", lookup: "mix-2", seed: second });
  send(socket, { type: "find-mix", lookup: "mix-3", seed: third });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(started).toEqual([VIDEO]);
  finish[0]?.([found]);
  await until(() => messages(socket).some((message) => message.type === "found"));
  await until(() => started.length === 2);
  expect(started).toEqual([VIDEO, third]);
  finish[1]?.([found]);
  await until(() => messages(socket).filter((message) => message.type === "found").length === 2);
  expect(messages(socket).slice(1)).toEqual([
    { type: "found", lookup: "mix-1", videos: [found] },
    { type: "found", lookup: "mix-3", videos: [found] },
  ]);
});

test("a mix that waits is not looked for once its room was left", async () => {
  server = await startStandIn();
  const started: VideoId[] = [];
  let finish: (videos: FoundVideo[] | null) => void = () => undefined;
  startPlayer({
    sound: soundStandIn().sound,
    printed: [],
    exited: [],
    findMix: (seed) => {
      started.push(seed);
      return new Promise((resolve) => (finish = resolve));
    },
  });
  const socket = await connected();
  await openRoom(socket);
  send(socket, { type: "find-mix", lookup: "mix-1", seed: VIDEO });
  await until(() => started.length === 1);
  send(socket, { type: "find-mix", lookup: "mix-2", seed: VIDEO });
  send(socket, { type: "waiting" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  finish([]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(started).toHaveLength(1);
});

test("a mix for a room that was left is not sent", async () => {
  server = await startStandIn();
  let finish: (videos: FoundVideo[] | null) => void = () => undefined;
  let started = false;
  startPlayer({
    sound: soundStandIn().sound,
    printed: [],
    exited: [],
    findMix: () => {
      started = true;
      return new Promise((resolve) => (finish = resolve));
    },
  });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const first = server.sockets[0];
  if (first === undefined) throw new Error("No socket");
  await openRoom(first);
  send(first, { type: "find-mix", lookup: "mix-1", seed: VIDEO });
  await until(() => started);
  send(first, { type: "room-ended" });
  await until(() => (server?.sockets.length ?? 0) === 2);
  const second = server.sockets[1];
  if (second === undefined) throw new Error("No second socket");
  send(second, { type: "waiting" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  finish([]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(messages(second)).toEqual([]);
});

test("a lookup that finishes after the room has ended is not sent anywhere", async () => {
  server = await startStandIn();
  let finish: (video: null) => void = () => undefined;
  const lookUp: LookUp = () => new Promise((resolve) => (finish = resolve));
  startPlayer({ sound: soundStandIn().sound, printed: [], exited: [], lookUp });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const first = server.sockets[0];
  if (first === undefined) throw new Error("No socket");
  await openRoom(first);
  send(first, { type: "resolve", lookup: "lookup-1", videoId: VIDEO });
  await new Promise((resolve) => setTimeout(resolve, 50));
  send(first, { type: "room-ended" });
  await until(() => (server?.sockets.length ?? 0) === 2);
  const second = server.sockets[1];
  if (second === undefined) throw new Error("No second socket");
  send(second, { type: "waiting" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  finish(null);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(messages(second)).toEqual([]);
});
