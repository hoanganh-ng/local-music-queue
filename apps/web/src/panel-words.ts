import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import type { Refusal } from "./page-actions.ts";
import type { RoomState } from "./room-connection.ts";
import { limitWords, wordsFor } from "./wording.ts";

/** The results panel has something to show while there is a lookup, or a refusal about adding. */
export function isPanelOpen({ lookup, refused }: RoomState): boolean {
  return lookup !== null || refused?.action === "find" || refused?.action === "add-song";
}

export type PanelWords = {
  readonly shown: readonly string[];
  /** Said to a screen reader only, because it can be seen at a row. */
  readonly spoken: readonly string[];
  readonly atRow: { readonly videoId: string; readonly words: string } | null;
};

/** What the panel says about the lookup, a refusal and the limit. */
export function panelWords(state: RoomState, { count, limit }: RoomView["ownWaiting"]): PanelWords {
  const { lookup, refused, unanswered } = state;
  const videos = lookup?.status === "found" ? lookup.videos : [];
  const isFull = count >= limit;
  const shown = lookupWords(state);
  const spoken: string[] = [];
  let atRow: PanelWords["atRow"] = null;
  let isLimitSaid = false;

  if (lookup?.status === "found") {
    if (videos.length > 0) spoken.push(videos.length === 1 ? "1 result." : "Results found.");
    const last = videos.find((video) => video.videoId === lookup.added.at(-1));
    if (last !== undefined) spoken.push(`Added ${last.title}.`);
  }
  // Refusals about the queue and the room are said where those are.
  if (refused?.action === "find" || refused?.action === "add-song") {
    const words = refusalWords(refused, limit);
    const video = videos.find((each) => each.videoId === refused.videoId);
    const isAboutLimit = refused.reason === "limit-reached";
    if (refused.action !== "add-song") shown.push(words);
    else if (video === undefined) {
      shown.push(`Another song was not added. ${words}`);
      isLimitSaid = isAboutLimit;
    } else if (!(isAboutLimit && isFull)) {
      // When the limit is reached the line below says it for every row.
      atRow = { videoId: video.videoId, words };
      spoken.push(`${video.title}: ${words}`);
    }
  }
  // Not for the song just added: the results are about to close, and would jump.
  const isAdding = unanswered.includes("add-song");
  const hasAdded = lookup?.status === "found" && lookup.added.length > 0;
  if (isFull && videos.length > 0 && !isLimitSaid && !isAdding && !hasAdded) {
    shown.push(limitWords(limit));
  }
  return { shown, spoken, atRow };
}

function lookupWords({ lookup }: RoomState): string[] {
  if (lookup?.status === "asking") return ["Searching…"];
  if (lookup?.status === "failed") return [wordsFor(lookup.reason)];
  if (lookup?.status === "found" && lookup.videos.length === 0)
    return ["Nothing was found. Live streams are left out."];
  return [];
}

function refusalWords({ reason }: Refusal, limit: number): string {
  return reason === "limit-reached" ? limitWords(limit) : wordsFor(reason);
}
