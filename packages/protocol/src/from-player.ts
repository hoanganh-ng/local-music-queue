import * as v from "valibot";
import { FAILURE_REASONS } from "./failure-reasons.ts";
import { id, playerFoundVideos, seconds, sequence } from "./fields.ts";

const why = v.picklist(FAILURE_REASONS);
const held = v.variant("state", [
  v.object({ state: v.literal("loading"), play: id }),
  v.object({ state: v.literal("sounding"), play: id, atSeconds: seconds }),
  v.object({ state: v.literal("paused"), play: id, atSeconds: seconds }),
  v.object({ state: v.literal("ended"), play: id }),
  v.object({ state: v.literal("failed"), play: id, hadStarted: v.boolean(), why }),
]);

export const FromPlayer = v.variant("type", [
  v.object({ type: v.literal("hello"), held: v.nullable(held) }),
  v.object({ type: v.literal("started"), report: sequence, play: id }),
  v.object({ type: v.literal("ended"), report: sequence, play: id }),
  v.object({ type: v.literal("failed"), report: sequence, play: id, why }),
  v.object({ type: v.literal("position"), play: id, seconds, number: sequence }),
  v.object({ type: v.literal("found"), lookup: id, videos: v.nullable(playerFoundVideos) }),
  v.object({ type: v.literal("new-code") }),
]);

export type FromPlayer = v.InferOutput<typeof FromPlayer>;
