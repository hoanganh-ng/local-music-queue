import { expect, expectTypeOf, test } from "vitest";
import type { HeldPlay } from "../../core/src/usecases/connect-player.ts";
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

test("core messages fit the schemas in the direction they travel", () => {
  type PageMessages = Extract<RoomMessage, { type: ToPage["type"] }>;
  type PlayerMessages = Extract<RoomMessage, { type: ToPlayer["type"] }>;
  type ParsedHeld = Extract<FromPlayer, { type: "hello" }>["held"];

  expectTypeOf<PageMessages["type"]>().toEqualTypeOf<
    "room" | "results" | "lookup-failed" | "room-ended"
  >();
  expectTypeOf<PlayerMessages["type"]>().toEqualTypeOf<
    "playback" | "search" | "resolve" | "find-mix" | "room-ended"
  >();
  expectTypeOf<PageMessages>().toExtend<ToPage>();
  expectTypeOf<PlayerMessages>().toExtend<ToPlayer>();
  expectTypeOf<RoomView>().toExtend<Extract<ToPage, { type: "room" }>["view"]>();
  expectTypeOf<ParsedHeld>().toExtend<WithoutBrands<HeldPlay> | null>();
});

test.each([
  { type: "ask-link", command, link: `https://youtu.be/${videoId}` },
  { type: "add-song", command, lookup, videoId },
  { type: "end-room", command },
] satisfies FromPage[])("round-trips the page's $type message", (message) => {
  expect(parseMessage(FromPage, JSON.stringify(message))).toEqual(message);
});

test.each([
  { type: "welcome", who: "opaque-person", expiresAt, now: expiresAt },
  {
    type: "room",
    view: {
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
      vote: { closesAt: expiresAt, totals: { skip: 2, keep: 1 }, mine: "skip" },
      pausedBecause: "failures",
      volume: 80,
      isAutoQueueOn: true,
      isSpeakerOnline: false,
      ownWaiting: { count: 1, limit: 5 },
    },
  },
  { type: "results", lookup, videos: [video] },
  { type: "lookup-failed", lookup, reason: "timed-out" },
  { type: "lookup-failed", lookup, reason: "player-failed" },
  { type: "answer", command, refused: "not-a-video-link" },
  { type: "answer", command, refused: null },
  { type: "room-ended" },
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
  const message = { type: "add-song", command, lookup, videoId: "--abcdefghi" };
  expect(parseMessage(FromPage, JSON.stringify(message))).toEqual(message);
});

test("bounds links without changing their text", () => {
  const message = { type: "ask-link", command: "c".repeat(64), link: ` ${"x".repeat(2046)} ` };
  expect(parseMessage(FromPage, JSON.stringify(message))).toEqual(message);
  expect(
    parseMessage(FromPage, JSON.stringify({ ...message, link: `${message.link}x` })),
  ).toBeNull();
  expect(parseMessage(FromPage, JSON.stringify({ ...message, command: "" }))).toBeNull();
});

test("drops unknown fields, including claimed identity and nested fields", () => {
  const action = { type: "end-room", command };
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
  { type: "found", lookup, videos: Array.from({ length: 11 }, () => video) },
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
