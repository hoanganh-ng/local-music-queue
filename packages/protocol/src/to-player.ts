import * as v from "valibot";
import { id, nonnegativeInteger, roomEnded, seconds, sequence, videoId, volume } from "./fields.ts";

export const ToPlayer = v.variant("type", [
  v.object({ type: v.literal("pairing-code"), code: id, expiresAt: nonnegativeInteger }),
  v.object({ type: v.literal("waiting") }),
  v.object({ type: v.literal("reconnect") }),
  v.object({ type: v.literal("in-room"), room: id }),
  v.object({
    type: v.literal("playback"),
    number: sequence,
    play: v.nullable(v.object({ id, videoId, fromSeconds: seconds })),
    isPaused: v.boolean(),
    volume,
  }),
  v.object({ type: v.literal("resolve"), lookup: id, videoId }),
  v.object({
    type: v.literal("search"),
    lookup: id,
    text: v.pipe(
      v.string(),
      v.minLength(1),
      v.maxLength(200),
      v.check((text) => !/\p{Cc}/u.test(text)),
    ),
  }),
  v.object({ type: v.literal("find-mix"), lookup: id, seed: videoId }),
  roomEnded,
  v.object({ type: v.literal("received"), report: sequence }),
]);

export type ToPlayer = v.InferOutput<typeof ToPlayer>;
