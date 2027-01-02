import { expect, expectTypeOf, test } from "vitest";
import { RESULTS_FROM_PLAYER, SEARCH_TEXT_MAX } from "../../core/src/domain/limits.ts";
import type { RoomEvent } from "../../core/src/domain/room-event.ts";
import type { HeldPlay } from "../../core/src/usecases/connect-player.ts";
import type { LogLine as CoreLogLine } from "../../core/src/usecases/log-line.ts";
import type { RoomMessage } from "../../core/src/usecases/messages.ts";
import type { RoomView } from "../../core/src/usecases/room-view.ts";
import {
  CLOSED,
  KEEP_ALIVE,
  PLAYER_VERSION,
  PLAYER_VERSION_HEADER,
  parseMessage,
  reconnectDelay,
} from "../src/connection.ts";
import { FAILURE_REASONS } from "../src/failure-reasons.ts";
import { FromPage } from "../src/from-page.ts";
import { FromPlayer } from "../src/from-player.ts";
import type { LogLine } from "../src/log-line.ts";
import { ToPage } from "../src/to-page.ts";
import { ToPlayer } from "../src/to-player.ts";

// The adapter restores core's string brands once the message has been parsed.
type WithoutBrands<T> = T extends string
  ? Exclude<keyof T, keyof string> extends never
    ? T
    : string
  : T extends object
    ? { [Key in keyof T]: WithoutBrands<T[Key]> }
    : T;

const command = "command-1";
const lookup = "lookup-1";
const play = "play-1";
const entry = "entry-1";
const videoId = "A1b2C3d4E_5";
const song = { videoId, title: "Một bài hát 🎵", channel: "Music", durationSeconds: 190.5 };
const video = { ...song, isLive: false };
const songView = {
  entry: "entry-1",
  song,
  addedBy: "Nguyễn Ánh 🎵",
  isMine: true,
  canRemove: true,
};
const expiresAt = 1_800_000_000_000;
const openView = {
  turn: 3,
  code: "ABC234",
  role: "guest",
  actions: ["search", "add-song", "vote"],
  voteBlocked: "already-kept",
  current: {
    ...songView,
    play,
    isStarting: false,
    positionSeconds: 2.5,
    measuredAt: expiresAt,
  },
  waiting: [songView, { ...songView, addedBy: null, isMine: false, canRemove: false }],
  vote: { closesAt: expiresAt, totals: { skip: 2, keep: 1 }, mine: "skip", skipsNeeded: 2 },
  kept: null,
  pausedBecause: "failures",
  volume: 80,
  isAutoQueueOn: true,
  afterQueue: "similar-songs",
  isSpeakerOnline: false,
  endsAt: expiresAt,
  ownWaiting: { count: 1, limit: 5 },
} satisfies Extract<ToPage, { type: "room" }>["view"];
const sleepingView = {
  turn: 4,
  code: "ABC234",
  name: "IT",
  speaker: null,
  role: "guest",
  owner: "Nguyễn Ánh 🎵",
  songs: 6,
  keptUntil: expiresAt,
} satisfies Extract<ToPage, { type: "sleeping" }>["view"];

test("core messages fit the schemas in the direction they travel", () => {
  type PageMessages = Extract<RoomMessage, { type: ToPage["type"] }>;
  type PlayerMessages = Extract<RoomMessage, { type: ToPlayer["type"] }>;
  type ParsedHeld = Extract<FromPlayer, { type: "hello" }>["held"];

  expectTypeOf<PageMessages["type"]>().toEqualTypeOf<
    "room" | "sleeping" | "results" | "lookup-failed" | "room-ended" | "log"
  >();
  expectTypeOf<CoreLogLine>().toExtend<LogLine>();
  expectTypeOf<LogLine["event"]["type"]>().toEqualTypeOf<RoomEvent["type"]>();
  expectTypeOf<PlayerMessages["type"]>().toEqualTypeOf<
    "playback" | "search" | "resolve" | "find-mix" | "room-ended"
  >();
  expectTypeOf<PageMessages>().toExtend<ToPage>();
  expectTypeOf<PlayerMessages>().toExtend<ToPlayer>();
  expectTypeOf<RoomView>().toExtend<Extract<ToPage, { type: "room" }>["view"]>();
  expectTypeOf<ParsedHeld>().toExtend<WithoutBrands<HeldPlay> | null>();
});

test.each([
  { type: "find", command, turn: 3, text: `https://youtu.be/${videoId}` },
  { type: "add-song", command, turn: 3, lookup, videoId },
  { type: "remove-song", command, turn: 3, entry },
  { type: "move-song", command, turn: 3, entry, toIndex: 0 },
  { type: "end-room", command, turn: 3 },
  { type: "skip-song", command, turn: 3, play },
  { type: "pause-room", command, turn: 3, play },
  { type: "pause-room", command, turn: 3, play: null },
  { type: "resume-room", command, turn: 3, play },
  { type: "resume-room", command, turn: 3, play: null },
  { type: "set-volume", command, turn: 3, percent: 40 },
  { type: "open-vote", command, turn: 3, play },
  { type: "cast-vote", command, turn: 3, play, choice: "skip" },
  { type: "cast-vote", command, turn: 3, play, choice: "keep" },
] satisfies FromPage[])("round-trips the page's $type message", (message) => {
  expect(parseMessage(FromPage, JSON.stringify(message))).toEqual(message);
});

test("a page or a room from before turns means the first", () => {
  const { turn: _open, ...fromBefore } = openView;
  const { turn: _asleep, ...incomplete } = sleepingView;
  const old = { type: "set-volume", command, percent: 40 };
  expect(parseMessage(FromPage, JSON.stringify(old))).toEqual({ ...old, turn: 1 });
  expect(parseMessage(FromPage, JSON.stringify({ ...old, turn: 0 }))).toBeNull();
  // A room that sleeps always knows its turn.
  expect(parseMessage(ToPage, JSON.stringify({ type: "sleeping", view: incomplete }))).toBeNull();
  expect(parseMessage(ToPage, JSON.stringify({ type: "room", view: fromBefore }))).toMatchObject({
    view: { turn: 1 },
  });
});

test("accepts read-activity with a whole before from 1", () => {
  const message = { type: "read-activity" as const, command, before: 1 };
  expect(parseMessage(FromPage, JSON.stringify(message))).toEqual(message);
});

test('accepts switch-auto-queue; refuses a missing isOn and "on"', () => {
  const off = { type: "switch-auto-queue" as const, command, turn: 1, isOn: false };
  const on = { type: "switch-auto-queue" as const, command, turn: 1, isOn: true };
  expect(parseMessage(FromPage, JSON.stringify(off))).toEqual(off);
  expect(parseMessage(FromPage, JSON.stringify(on))).toEqual(on);
  expect(parseMessage(FromPage, JSON.stringify({ type: "switch-auto-queue", command }))).toBeNull();
  expect(
    parseMessage(FromPage, JSON.stringify({ type: "switch-auto-queue", command, isOn: "on" })),
  ).toBeNull();
});

test("accepts remove-song and move-song", () => {
  const remove = { type: "remove-song" as const, command, turn: 1, entry };
  const move = { type: "move-song" as const, command, turn: 1, entry, toIndex: 2 };
  expect(parseMessage(FromPage, JSON.stringify(remove))).toEqual(remove);
  expect(parseMessage(FromPage, JSON.stringify(move))).toEqual(move);
});

const songLine = { title: "Một bài hát 🎵", videoId };
const everyKind: LogLine[] = [
  { cursor: 1, at: expiresAt, event: { type: "joined", person: "Ann", isMine: true } },
  {
    cursor: 2,
    at: expiresAt,
    event: { type: "song-added", entry: songLine, by: "Ann", isMine: false },
  },
  {
    cursor: 3,
    at: expiresAt,
    event: { type: "song-removed", entry: songLine, by: "Ann", isMine: true },
  },
  {
    cursor: 4,
    at: expiresAt,
    event: { type: "song-moved", entry: songLine, by: "Olga", isMine: false },
  },
  { cursor: 5, at: expiresAt, event: { type: "auto-picked", entry: songLine } },
  { cursor: 6, at: expiresAt, event: { type: "song-started", entry: songLine } },
  {
    cursor: 7,
    at: expiresAt,
    event: { type: "song-skipped", entry: songLine, by: null, isMine: false },
  },
  {
    cursor: 8,
    at: expiresAt,
    event: { type: "song-skipped", entry: songLine, by: "Olga", isMine: false },
  },
  {
    cursor: 9,
    at: expiresAt,
    event: { type: "song-failed", entry: songLine, why: "blocked" },
  },
  { cursor: 10, at: expiresAt, event: { type: "paused", by: "Olga", isMine: false } },
  { cursor: 11, at: expiresAt, event: { type: "resumed", by: "Olga", isMine: true } },
  { cursor: 12, at: expiresAt, event: { type: "vote-opened" } },
  {
    cursor: 13,
    at: expiresAt,
    event: { type: "vote-closed", result: "skip", totals: { skip: 2, keep: 0 } },
  },
  {
    cursor: 14,
    at: expiresAt,
    event: { type: "auto-queue-switched", enabled: false, by: "Olga", isMine: false },
  },
  { cursor: 15, at: expiresAt, event: { type: "auto-queue-rested" } },
  { cursor: 16, at: expiresAt, event: { type: "auto-queue-woke" } },
  { cursor: 17, at: expiresAt, event: { type: "paused-after-failures" } },
  { cursor: 18, at: expiresAt, event: { type: "player-lost" } },
  { cursor: 19, at: expiresAt, event: { type: "player-returned" } },
  { cursor: 20, at: expiresAt, event: { type: "room-woke", by: "Olga", isMine: true } },
];

test("every kind of line is accepted", () => {
  expect(new Set(everyKind.map((line) => line.event.type))).toEqual(
    new Set<RoomEvent["type"]>([
      "joined",
      "song-added",
      "song-removed",
      "song-moved",
      "auto-picked",
      "song-started",
      "song-skipped",
      "song-failed",
      "paused",
      "resumed",
      "vote-opened",
      "vote-closed",
      "auto-queue-switched",
      "auto-queue-rested",
      "auto-queue-woke",
      "paused-after-failures",
      "player-lost",
      "player-returned",
      "room-woke",
    ]),
  );
  for (const line of everyKind) {
    const message = { type: "log" as const, lines: [line] };
    expect(parseMessage(ToPage, JSON.stringify(message))).toEqual(message);
  }
  const activity = {
    type: "activity" as const,
    before: null,
    lines: everyKind.toReversed(),
    hasOlder: false,
  };
  expect(parseMessage(ToPage, JSON.stringify(activity))).toEqual(activity);
});

test.each([0, 0.5])("refuses before of %s", (before) => {
  expect(
    parseMessage(FromPage, JSON.stringify({ type: "read-activity", command, before })),
  ).toBeNull();
});

test.each([-1, 1.5])("refuses toIndex of %s", (toIndex) => {
  expect(
    parseMessage(FromPage, JSON.stringify({ type: "move-song", command, entry, toIndex })),
  ).toBeNull();
});

test("refuses a missing entry", () => {
  expect(parseMessage(FromPage, JSON.stringify({ type: "remove-song", command }))).toBeNull();
  expect(
    parseMessage(FromPage, JSON.stringify({ type: "move-song", command, toIndex: 0 })),
  ).toBeNull();
});

test.each([-1, 101, 0.5])("refuses percent of %s", (percent) => {
  expect(
    parseMessage(FromPage, JSON.stringify({ type: "set-volume", command, percent })),
  ).toBeNull();
});

test("refuses a choice of stop", () => {
  expect(
    parseMessage(FromPage, JSON.stringify({ type: "cast-vote", command, play, choice: "stop" })),
  ).toBeNull();
});

test.each(["skip-song", "pause-room", "resume-room", "open-vote", "cast-vote"] as const)(
  "refuses a missing play on %s",
  (type) => {
    const message = type === "cast-vote" ? { type, command, choice: "skip" } : { type, command };
    expect(parseMessage(FromPage, JSON.stringify(message))).toBeNull();
  },
);

test.each(["skip-song", "open-vote", "cast-vote"] as const)(
  "refuses null for play on %s",
  (type) => {
    const message =
      type === "cast-vote"
        ? { type, command, play: null, choice: "skip" }
        : { type, command, play: null };
    expect(parseMessage(FromPage, JSON.stringify(message))).toBeNull();
  },
);

test.each([
  { type: "welcome", who: "opaque-person", expiresAt, now: expiresAt },
  {
    type: "room",
    view: openView,
  },
  { type: "sleeping", view: sleepingView },
  { type: "results", lookup, videos: [video] },
  { type: "lookup-failed", lookup, reason: "timed-out" },
  { type: "lookup-failed", lookup, reason: "player-failed" },
  { type: "answer", command, refused: "not-a-video-link" },
  { type: "answer", command, refused: null },
  { type: "room-ended" },
  {
    type: "log",
    lines: [{ cursor: 1, at: expiresAt, event: { type: "joined", person: "Ann", isMine: true } }],
  },
  {
    type: "activity",
    before: null,
    lines: [{ cursor: 1, at: expiresAt, event: { type: "vote-opened" } }],
    hasOlder: false,
  },
  {
    type: "activity",
    before: 12,
    lines: [{ cursor: 11, at: expiresAt, event: { type: "player-lost" } }],
    hasOlder: true,
  },
] satisfies ToPage[])("round-trips the cloud's $type message to a page", (message) => {
  expect(parseMessage(ToPage, JSON.stringify(message))).toEqual(message);
});

test.each([
  { label: "no play", held: null },
  { label: "loading", held: { play, state: "loading" } },
  { label: "sounding", held: { play, state: "sounding", atSeconds: 5.5 } },
  { label: "paused", held: { play, state: "paused", atSeconds: 3 } },
  { label: "ended", held: { play, state: "ended" } },
  {
    label: "failed before starting",
    held: { play, state: "failed", hadStarted: false, why: "The song took too long to start" },
  },
  {
    label: "failed after starting",
    held: { play, state: "failed", hadStarted: true, why: "The player had a problem" },
  },
] satisfies { label: string; held: Extract<FromPlayer, { type: "hello" }>["held"] }[])(
  "round-trips hello with $label",
  ({ held }) => {
    const message = { type: "hello", held };
    expect(parseMessage(FromPlayer, JSON.stringify(message))).toEqual(message);
  },
);

test.each([
  { type: "started", report: 1, play },
  { type: "ended", report: 2, play },
  { type: "failed", report: 3, play, why: "This song is not available" },
  { type: "position", play, seconds: 4.5, number: 1 },
  { type: "found", lookup, videos: [{ ...video, durationSeconds: null }] },
  { type: "found", lookup, videos: null },
  { type: "new-code" },
] satisfies FromPlayer[])("round-trips the player's $type message", (message) => {
  expect(parseMessage(FromPlayer, JSON.stringify(message))).toEqual(message);
});

test.each([
  { type: "pairing-code", code: "ABC23467", expiresAt },
  { type: "waiting" },
  { type: "reconnect" },
  { type: "in-room", room: "room-1" },
  {
    type: "playback",
    number: 1,
    play: { id: play, videoId, fromSeconds: 2.5 },
    isPaused: false,
    volume: 75,
  },
  { type: "playback", number: 2, play: null, isPaused: true, volume: 100 },
  { type: "resolve", lookup, videoId },
  { type: "search", lookup, text: "a song" },
  { type: "find-mix", lookup, seed: videoId },
  { type: "room-ended" },
  { type: "received", report: 3 },
] satisfies ToPlayer[])("round-trips the cloud's $type message to a player", (message) => {
  expect(parseMessage(ToPlayer, JSON.stringify(message))).toEqual(message);
});

test.each([
  "{",
  "null",
  '{"type":"unknown"}',
  '{"type":"end-room"}',
  JSON.stringify({ type: "end-room", command: "c".repeat(65) }),
])("returns null for invalid input %s", (text) => {
  expect(parseMessage(FromPage, text)).toBeNull();
});

test.each(["A1b2C3d4E_", "--abc", "--abcdefghi\n", "--abcdefg/i"])(
  "refuses the malformed video ID %j",
  (badId) => {
    expect(
      parseMessage(FromPage, JSON.stringify({ type: "add-song", command, lookup, videoId: badId })),
    ).toBeNull();
  },
);

test("accepts an 11-character video ID starting with two hyphens", () => {
  const message = { type: "add-song", command, turn: 1, lookup, videoId: "--abcdefghi" };
  expect(parseMessage(FromPage, JSON.stringify(message))).toEqual(message);
});

test("bounds find text without changing it", () => {
  const message = { type: "find", command: "c".repeat(64), turn: 1, text: ` ${"x".repeat(2046)} ` };
  expect(parseMessage(FromPage, JSON.stringify(message))).toEqual(message);
  expect(parseMessage(FromPage, JSON.stringify({ ...message, text: "x" }))).toEqual({
    ...message,
    text: "x",
  });
  expect(parseMessage(FromPage, JSON.stringify({ ...message, text: "" }))).toBeNull();
  expect(
    parseMessage(FromPage, JSON.stringify({ ...message, text: `${message.text}x` })),
  ).toBeNull();
  expect(parseMessage(FromPage, JSON.stringify({ ...message, command: "" }))).toBeNull();
});

test("protocol bounds match the room's search limits", () => {
  expect(SEARCH_TEXT_MAX).toBe(200);
  expect(RESULTS_FROM_PLAYER).toBe(15);
});

test("bounds a search the player is asked to run", () => {
  const message = { type: "search" as const, lookup, text: "x".repeat(SEARCH_TEXT_MAX) };
  expect(parseMessage(ToPlayer, JSON.stringify(message))).toEqual(message);
  expect(parseMessage(ToPlayer, JSON.stringify({ ...message, text: "x" }))).toEqual({
    ...message,
    text: "x",
  });
  expect(parseMessage(ToPlayer, JSON.stringify({ ...message, text: "" }))).toBeNull();
  expect(
    parseMessage(ToPlayer, JSON.stringify({ ...message, text: "x".repeat(SEARCH_TEXT_MAX + 1) })),
  ).toBeNull();
  expect(parseMessage(ToPlayer, JSON.stringify({ ...message, text: "a\nb" }))).toBeNull();
});

test("the player may send fifteen videos, and a page still at most ten", () => {
  const fifteen = Array.from({ length: RESULTS_FROM_PLAYER }, () => video);
  const found = { type: "found" as const, lookup, videos: fifteen };
  expect(parseMessage(FromPlayer, JSON.stringify(found))).toEqual(found);
  const ten = fifteen.slice(0, 10);
  const results = { type: "results" as const, lookup, videos: ten };
  expect(parseMessage(ToPage, JSON.stringify(results))).toEqual(results);
  expect(parseMessage(ToPage, JSON.stringify({ ...results, videos: [...ten, video] }))).toBeNull();
});

test("an answer may hold 60 songs, and not 61", () => {
  const sixty = Array.from({ length: 60 }, () => video);
  const found = { type: "found" as const, lookup, videos: sixty };
  expect(parseMessage(FromPlayer, JSON.stringify(found))).toEqual(found);
  expect(
    parseMessage(FromPlayer, JSON.stringify({ ...found, videos: [...sixty, video] })),
  ).toBeNull();
});

test("drops unknown fields, including claimed identity and nested fields", () => {
  const action = { type: "end-room", command, turn: 1 };
  expect(parseMessage(FromPage, JSON.stringify({ ...action, person: "someone-else" }))).toEqual(
    action,
  );

  const message = { type: "found", lookup, videos: [video] };
  const withExtras = { ...message, extra: true, videos: [{ ...video, extra: true }] };
  expect(parseMessage(FromPlayer, JSON.stringify(withExtras))).toEqual(message);
});

test.each([
  { type: "started", report: 0, play },
  { type: "ended", report: Number.MAX_SAFE_INTEGER + 1, play },
  { type: "ended", report: 1.5, play },
  { type: "position", play, seconds: -1, number: 1 },
  { type: "position", play, seconds: Number.MAX_SAFE_INTEGER + 1, number: 1 },
  { type: "position", play, seconds: 0, number: 0 },
  { type: "position", play, seconds: 0, number: 1.5 },
  { type: "failed", report: 1, play, why: "raw error" },
  { type: "hello", held: { play, state: "paused" } },
  { type: "hello", held: { play, state: "sounding", atSeconds: -1 } },
  { type: "hello", held: { play, state: "failed", hadStarted: true, why: "raw error" } },
  { type: "found", lookup, videos: Array.from({ length: 61 }, () => video) },
  { type: "found", lookup, videos: [{ ...video, durationSeconds: -1 }] },
  { type: "found", lookup, videos: [{ ...video, title: "x".repeat(301) }] },
  { type: "found", lookup, videos: [{ ...video, channel: "x".repeat(301) }] },
])("refuses invalid player data in $type", (message) => {
  expect(parseMessage(FromPlayer, JSON.stringify(message))).toBeNull();
});

test("refuses numeric JSON overflow", () => {
  expect(
    parseMessage(FromPlayer, '{"type":"position","play":"p","number":1,"seconds":1e999}'),
  ).toBeNull();
});

test("applications share the fixed failure reasons", () => {
  expect(FAILURE_REASONS).toEqual([
    "This song cannot be played outside YouTube",
    "This song is not available",
    "The song took too long to start",
    "The player had a problem",
  ]);
  for (const why of FAILURE_REASONS) {
    const message = { type: "failed", report: 1, play, why };
    expect(parseMessage(FromPlayer, JSON.stringify(message))).toEqual(message);
  }
});

test("applications share the fixed connection values", () => {
  expect(PLAYER_VERSION).toBe(1);
  expect(PLAYER_VERSION_HEADER).toBe("x-player-version");
  expect(KEEP_ALIVE).toEqual({ ask: "ping", answer: "pong", everyMs: 60_000, lostAfterMs: 10_000 });
  expect(CLOSED).toEqual({
    sessionOver: 4001,
    notAMember: 4003,
    roomEnded: 4004,
    outdated: 4005,
    replaced: 4009,
    badMessage: 4010,
  });
});

test("reconnect delay grows with jitter from one second up to thirty", () => {
  expect(reconnectDelay(0, 0)).toBe(1_000);
  expect(reconnectDelay(9, 1)).toBe(30_000);
  expect(reconnectDelay(3, 0)).toBe(4_000);
  expect(reconnectDelay(3, 0.5)).toBe(6_000);
  expect(reconnectDelay(3, 1)).toBe(8_000);
  expect(reconnectDelay(9, 0)).toBe(15_000);
});
