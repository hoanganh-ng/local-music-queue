import * as v from "valibot";
import { id, videoId } from "./fields.ts";

export const FromPage = v.variant("type", [
  v.object({
    type: v.literal("find"),
    command: id,
    text: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
  }),
  v.object({ type: v.literal("add-song"), command: id, lookup: id, videoId }),
  v.object({ type: v.literal("end-room"), command: id }),
]);

export type FromPage = v.InferOutput<typeof FromPage>;
