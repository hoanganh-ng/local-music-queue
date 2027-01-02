import type { Speaker } from "./api.ts";

/** Paired, but neither waiting for a room nor in one. */
export const isAbsent = (speaker: Speaker) => !speaker.isWaiting && speaker.room === null;

/** On Home and in its questions, which have to tell speakers without a name apart. */
export function calledOnHome(speakers: readonly Speaker[], pairing: string): string {
  const unnamed = speakers.filter((each) => each.name === null);
  const place = unnamed.findIndex((each) => each.pairing === pairing);
  if (place < 0) return speakers.find((each) => each.pairing === pairing)?.name ?? "Speaker";
  return unnamed.length < 2 ? "Speaker" : `Speaker ${place + 1}`;
}
