import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import type { FromPage } from "@lmq/protocol/from-page.ts";
import { useRef } from "preact/hooks";
import type { Refusal } from "./page-actions.ts";
import type { RoomConnection } from "./room-connection.ts";
import { wordsFor } from "./wording.ts";

/** What is said here. Refusals about the queue, adding and the room are said where those are. */
const actions: readonly FromPage["type"][] = [
  "skip-song",
  "pause-room",
  "resume-room",
  "set-volume",
  "open-vote",
  "cast-vote",
];

/** Why the room would not do what was last asked of the music. */
export function PlaybackLine({ connection, view }: { connection: RoomConnection; view: RoomView }) {
  const { refused } = connection.state;
  const isHere = refused !== null && actions.includes(refused.action);
  const said = useStillTrue(isHere ? refused : null, view);
  // Always here, so that what appears in it is heard.
  return <div role="status">{said !== null && <p class="refused">{wordsFor(said.reason)}</p>}</div>;
}

type Seen = { of: Refusal; play: string | null; hadVote: boolean; isPast: boolean };

/**
 * A refusal is about the music as it was when it arrived. It goes once that has passed, and does
 * not come back.
 */
function useStillTrue(refused: Refusal | null, view: RoomView): Refusal | null {
  const seen = useRef<Seen | null>(null);
  if (refused === null) return null;
  const play = view.current?.play ?? null;
  if (seen.current?.of !== refused) {
    seen.current = { of: refused, play, hadVote: false, isPast: false };
  }
  const known = seen.current;
  // The refusal may arrive before the view with the vote, so only a vote seen can be over.
  const isVoteOver = refused.reason === "vote-running" && known.hadVote && view.vote === null;
  if (play !== known.play || isVoteOver) known.isPast = true;
  known.hadVote ||= view.vote !== null;
  return known.isPast ? null : refused;
}
