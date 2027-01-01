import * as v from "valibot";
import { id, nonnegativeInteger, sequence, videoId, volume } from "./fields.ts";

const choice = v.picklist(["skip", "keep"]);

export const FromPage = v.variant("type", [
  v.object({
    type: v.literal("find"),
    command: id,
    text: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
  }),
  v.object({ type: v.literal("add-song"), command: id, lookup: id, videoId }),
  v.object({ type: v.literal("remove-song"), command: id, entry: id }),
  v.object({ type: v.literal("move-song"), command: id, entry: id, toIndex: nonnegativeInteger }),
  v.object({ type: v.literal("end-room"), command: id }),
  v.object({ type: v.literal("skip-song"), command: id, play: id }),
  v.object({ type: v.literal("pause-room"), command: id, play: v.nullable(id) }),
  v.object({ type: v.literal("resume-room"), command: id, play: v.nullable(id) }),
  v.object({ type: v.literal("set-volume"), command: id, percent: volume }),
  v.object({ type: v.literal("open-vote"), command: id, play: id }),
  v.object({ type: v.literal("cast-vote"), command: id, play: id, choice }),
  v.object({ type: v.literal("switch-auto-queue"), command: id, isOn: v.boolean() }),
  v.object({ type: v.literal("read-activity"), command: id, before: sequence }),
]);

export type FromPage = v.InferOutput<typeof FromPage>;
