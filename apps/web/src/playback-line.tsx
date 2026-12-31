import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import type { FromPage } from "@lmq/protocol/from-page.ts";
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
export function PlaybackLine({ connection }: { connection: RoomConnection; view: RoomView }) {
  const { refused } = connection.state;
  const isHere = refused !== null && actions.includes(refused.action);
  // Always here, so that what appears in it is heard.
  return <div role="status">{isHere && <p class="refused">{wordsFor(refused.reason)}</p>}</div>;
}
