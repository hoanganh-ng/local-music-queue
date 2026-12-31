import { expect, test } from "vitest";
import { wantedSong } from "../src/wanted-song.ts";

test.each([
  ["  sơn   tùng\n mtp ", { kind: "words", text: "sơn tùng mtp" }],
  ["AC/DC", { kind: "words", text: "AC/DC" }],
  ["youtube.com songs", { kind: "words", text: "youtube.com songs" }],
  ["what is love?", { kind: "words", text: "what is love?" }],
  ["-v --exec x", { kind: "words", text: "-v --exec x" }],
  ["youtu.be/A1b2C3d4E_5", { kind: "video", videoId: "A1b2C3d4E_5" }],
  ["Music.YouTube.com/watch?v=A1b2C3d4E_5", { kind: "video", videoId: "A1b2C3d4E_5" }],
  ["https://example.com/song", { kind: "not-a-video-link" }],
  ["youtube.com/playlist?list=x", { kind: "not-a-video-link" }],
  [" \u0000\n ", { kind: "nothing" }],
])("%j is understood", (text, wanted) => expect(wantedSong(text)).toEqual(wanted));
