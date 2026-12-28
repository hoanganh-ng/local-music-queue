import { expect, test } from "vitest";
import { parseVideoId, toSong } from "../../src/domain/song.ts";
import { aSong } from "./builders.ts";

test("accepts an 11-character video ID", () =>
  expect(parseVideoId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ"));
test.each(["", "short", "dQw4w9WgXcQ1", "dQw4w9WgXc ", "../etc/passw"])(
  "refuses %j as a video ID",
  (text) => expect(parseVideoId(text)).toBeNull(),
);
test("refuses a live stream", () =>
  expect(toSong({ ...aSong("a"), isLive: true })).toEqual({ ok: false, reason: "live-stream" }));
test("a song carries no live flag", () =>
  expect(toSong({ ...aSong("a"), isLive: false })).toEqual({ ok: true, song: aSong("a") }));
