import type { Api } from "./api.ts";

export type Speaker =
  // "looking" has not been found waiting yet. "offline" has been asked about often enough.
  | { readonly status: "unpaired" | "looking" | "ready" | "offline" }
  | { readonly status: "open"; readonly room: string; readonly code: string };

export type SpeakerAnswer = Extract<Awaited<ReturnType<Api["speaker"]>>, { ok: true }>["value"];

/** `absent` is what to make of a paired speaker that is not there. */
export function speakerFrom(answer: SpeakerAnswer, absent: "looking" | "offline"): Speaker {
  if (!answer.isPaired) return { status: "unpaired" };
  if (answer.room !== null) return { status: "open", room: answer.room.id, code: answer.room.code };
  return { status: answer.isWaiting ? "ready" : absent };
}
