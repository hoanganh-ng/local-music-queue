import * as v from "valibot";
import { nonnegativeInteger, sequence, videoId } from "./fields.ts";

const name = v.pipe(v.string(), v.maxLength(100));
const title = v.pipe(v.string(), v.maxLength(300));
const song = v.object({ title, videoId });
const mine = { isMine: v.boolean() };
const byPerson = { by: name, ...mine };

const event = v.variant("type", [
  v.object({ type: v.literal("joined"), person: name, ...mine }),
  v.object({ type: v.literal("song-added"), entry: song, ...byPerson }),
  v.object({ type: v.literal("song-removed"), entry: song, ...byPerson }),
  v.object({ type: v.literal("song-moved"), entry: song, ...byPerson }),
  v.object({ type: v.literal("auto-picked"), entry: song }),
  v.object({ type: v.literal("song-started"), entry: song }),
  v.object({
    type: v.literal("song-skipped"),
    entry: song,
    by: v.nullable(name), // null when a vote did it
    ...mine,
  }),
  v.object({ type: v.literal("song-failed"), entry: song, why: title }),
  v.object({ type: v.literal("paused"), ...byPerson }),
  v.object({ type: v.literal("resumed"), ...byPerson }),
  v.object({ type: v.literal("room-woke"), ...byPerson }),
  v.object({ type: v.literal("vote-opened") }),
  v.object({
    type: v.literal("vote-closed"),
    result: v.picklist(["skip", "keep"]),
    totals: v.object({ skip: nonnegativeInteger, keep: nonnegativeInteger }),
  }),
  v.object({
    type: v.literal("auto-queue-switched"),
    enabled: v.boolean(),
    ...byPerson,
  }),
  v.object({ type: v.literal("auto-queue-rested") }),
  v.object({ type: v.literal("auto-queue-woke") }),
  v.object({ type: v.literal("paused-after-failures") }),
  v.object({ type: v.literal("player-lost") }),
  v.object({ type: v.literal("player-returned") }),
]);

/** One activity line as a page receives it. */
export const LogLine = v.object({
  cursor: sequence,
  at: nonnegativeInteger,
  event,
});

export type LogLine = v.InferOutput<typeof LogLine>;
