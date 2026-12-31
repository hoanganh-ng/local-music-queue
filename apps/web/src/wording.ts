import type { addSong } from "@lmq/core/usecases/add-song.ts";
import type { endRoom } from "@lmq/core/usecases/end-room.ts";
import type { joinRoom } from "@lmq/core/usecases/join-room.ts";
import type { moveSong } from "@lmq/core/usecases/move-song.ts";
import type { pairPlayer } from "@lmq/core/usecases/pair-player.ts";
import type { removeSong } from "@lmq/core/usecases/remove-song.ts";
import type { resolveLink } from "@lmq/core/usecases/resolve-link.ts";
import type { searchSongs } from "@lmq/core/usecases/search-songs.ts";
import type { startRoom } from "@lmq/core/usecases/start-room.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";

type Refusals<UseCase extends (...args: never[]) => Promise<{ readonly ok: boolean }>> = Extract<
  Awaited<ReturnType<UseCase>>,
  { readonly ok: false; readonly reason: string }
>["reason"];

export type Reason =
  | Refusals<typeof addSong>
  | Refusals<typeof endRoom>
  | Refusals<typeof joinRoom>
  | Refusals<typeof moveSong>
  | Refusals<typeof pairPlayer>
  | Refusals<typeof removeSong>
  | Refusals<typeof resolveLink>
  | Refusals<typeof searchSongs>
  | Refusals<typeof startRoom>
  | Extract<ToPage, { type: "lookup-failed" }>["reason"]
  | "not-a-video-link" // answered by the cloud before the room's rules
  | "search-too-long" // found by the page, which must not send it
  | "try-again";

/** The number is the room's, which the pages do not know by themselves. */
export function limitWords(limit: number): string {
  return `You have ${limit} waiting. A slot opens when one plays.`;
}

const words: Record<Reason, string> = {
  "already-waiting": "That song is already waiting.",
  "auto-pick": "Automatic songs cannot be moved.",
  forbidden: "You are not allowed to do that.",
  "has-player": "A player is already paired with your account.",
  // Without the number, which only the room knows. `limitWords` says it where it is known.
  "limit-reached": "You have no free slot. A slot opens when one plays.",
  "search-too-long": "That is too long. Use fewer words.",
  "live-stream": "Live streams cannot be added.",
  "no-player": "Pair a player first.",
  "no-such-room": "No room has this code.",
  "not-a-member": "You are not in this room.",
  "not-a-video-link": "That is not a link to a YouTube video.",
  "not-waiting": "That song is no longer waiting.",
  "player-failed": "The speaker could not search. Try again.",
  "player-offline": "The speaker is offline.",
  "room-ended": "The room has ended.",
  "search-again": "Search again, then add the song.",
  "service-full": "Every room is in use. Try again later, once another room has ended.",
  "start-failed": "The room could not be started. Try again.",
  "timed-out": "No answer from the speaker. Try again.",
  "too-many-attempts": "Too many wrong codes. Wait a few minutes.",
  "too-many-lookups": "Too many searches. Wait a minute.",
  "try-again": "Something went wrong. Try again.",
  "wrong-code": "That code is not right. Use the newest one the player shows.",
};

export function wordsFor(reason: string): string {
  return Object.hasOwn(words, reason) ? words[reason as Reason] : words["try-again"];
}
