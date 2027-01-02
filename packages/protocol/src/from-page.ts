import * as v from "valibot";
import { id, nonnegativeInteger, sequence, videoId, volume } from "./fields.ts";

const choice = v.picklist(["skip", "keep"]);

/**
 * Everything that changes something says in which turn of the room the page was. A page from before
 * turns existed can only mean the first, which is over once the room has slept.
 */
const asked = { command: id, turn: v.optional(sequence, 1) };

export const FromPage = v.variant("type", [
  v.object({
    type: v.literal("find"),
    ...asked,
    text: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
  }),
  v.object({ type: v.literal("add-song"), ...asked, lookup: id, videoId }),
  v.object({ type: v.literal("remove-song"), ...asked, entry: id }),
  v.object({ type: v.literal("move-song"), ...asked, entry: id, toIndex: nonnegativeInteger }),
  v.object({ type: v.literal("end-room"), ...asked }),
  v.object({ type: v.literal("skip-song"), ...asked, play: id }),
  v.object({ type: v.literal("pause-room"), ...asked, play: v.nullable(id) }),
  v.object({ type: v.literal("resume-room"), ...asked, play: v.nullable(id) }),
  v.object({ type: v.literal("set-volume"), ...asked, percent: volume }),
  v.object({ type: v.literal("open-vote"), ...asked, play: id }),
  v.object({ type: v.literal("cast-vote"), ...asked, play: id, choice }),
  v.object({ type: v.literal("switch-auto-queue"), ...asked, isOn: v.boolean() }),
  v.object({ type: v.literal("read-activity"), command: id, before: sequence }),
]);

export type FromPage = v.InferOutput<typeof FromPage>;
