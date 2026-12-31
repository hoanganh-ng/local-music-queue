import * as v from "valibot";

export const id = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
export const videoId = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{11}$/));
export const seconds = v.pipe(v.number(), v.minValue(0), v.maxValue(Number.MAX_SAFE_INTEGER));
export const sequence = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
export const nonnegativeInteger = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
export const volume = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(100));

const songText = v.pipe(v.string(), v.maxLength(300));
export const songFields = {
  videoId,
  title: songText,
  channel: songText,
  durationSeconds: v.nullable(seconds),
};

const foundVideo = v.object({ ...songFields, isLive: v.boolean() });

export const foundVideos = v.pipe(v.array(foundVideo), v.maxLength(10), v.readonly());

export const playerFoundVideos = v.pipe(v.array(foundVideo), v.maxLength(15), v.readonly());

export const roomEnded = v.object({ type: v.literal("room-ended") });
