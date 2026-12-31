import * as v from "valibot";
import { id, videoId } from "./fields.ts";

export const FromPage = v.variant("type", [
  v.object({
    type: v.literal("ask-link"),
    command: id,
    link: v.pipe(v.string(), v.maxLength(2048)),
  }),
  v.object({ type: v.literal("add-song"), command: id, lookup: id, videoId }),
  v.object({ type: v.literal("end-room"), command: id }),
]);

export type FromPage = v.InferOutput<typeof FromPage>;
