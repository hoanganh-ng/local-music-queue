import type { parsePlayerName } from "@lmq/core/domain/player-name.ts";
import type { addSong } from "@lmq/core/usecases/add-song.ts";
import type { castVote } from "@lmq/core/usecases/cast-vote.ts";
import type { endRoom } from "@lmq/core/usecases/end-room.ts";
import type { joinRoom } from "@lmq/core/usecases/join-room.ts";
import type { moveSong } from "@lmq/core/usecases/move-song.ts";
import type { namePlayer } from "@lmq/core/usecases/name-player.ts";
import type { openVote } from "@lmq/core/usecases/open-vote.ts";
import type { pairPlayer } from "@lmq/core/usecases/pair-player.ts";
import type { pauseRoom } from "@lmq/core/usecases/pause-room.ts";
import type { removeSong } from "@lmq/core/usecases/remove-song.ts";
import type { resolveLink } from "@lmq/core/usecases/resolve-link.ts";
import type { resumeRoom } from "@lmq/core/usecases/resume-room.ts";
import type { searchSongs } from "@lmq/core/usecases/search-songs.ts";
import type { setVolume } from "@lmq/core/usecases/set-volume.ts";
import type { skipSong } from "@lmq/core/usecases/skip-song.ts";
import type { startRoom } from "@lmq/core/usecases/start-room.ts";
import type { unpairPlayer } from "@lmq/core/usecases/unpair-player.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";

type Refusals<UseCase extends (...args: never[]) => Promise<{ readonly ok: boolean }>> = Extract<
  Awaited<ReturnType<UseCase>>,
  { readonly ok: false; readonly reason: string }
>["reason"];

export type Reason =
  | Refusals<typeof addSong>
  | Refusals<typeof castVote>
  | Refusals<typeof endRoom>
  | Refusals<typeof joinRoom>
  | Refusals<typeof moveSong>
  | Refusals<typeof namePlayer>
  | Refusals<typeof openVote>
  | Refusals<typeof pairPlayer>
  | Refusals<typeof pauseRoom>
  | Refusals<typeof removeSong>
  | Refusals<typeof resolveLink>
  | Refusals<typeof resumeRoom>
  | Refusals<typeof searchSongs>
  | Refusals<typeof setVolume>
  | Refusals<typeof skipSong>
  | Refusals<typeof startRoom>
  | Refusals<typeof unpairPlayer>
  | Extract<ReturnType<typeof parsePlayerName>, { readonly ok: false }>["reason"]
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
  "already-kept": "The room has already kept this song.",
  "already-paused": "The music is already paused.",
  "auto-pick": "Automatic songs cannot be moved.",
  forbidden: "You are not allowed to do that.",
  // Without the number, which only the room knows. `limitWords` says it where it is known.
  "limit-reached": "You have no free slot. A slot opens when one plays.",
  "search-too-long": "That is too long. Use fewer words.",
  "live-stream": "Live streams cannot be added.",
  "name-too-long": "Use a shorter name.",
  "no-such-room": "No room has this code.",
  "no-such-speaker": "This speaker is no longer paired with you.",
  "no-vote": "The vote is over.",
  "other-room-open": "Another of your rooms is open. Check it, then try again.",
  "out-of-range": "Something went wrong. Try again.",
  "not-a-member": "You are not in this room.",
  "not-a-video-link": "That is not a link to a YouTube video.",
  "not-paused": "The music is already playing.",
  "nothing-playing": "Nothing is playing.",
  "opened-recently": "You started a vote a few minutes ago. Wait a little.",
  "not-waiting": "That song is no longer waiting.",
  "player-failed": "The speaker could not search. Try again.",
  "player-offline": "The speaker is offline.",
  "room-ended": "The room has ended.",
  "room-sleeping": "This room is sleeping.",
  "search-again": "Search again, then add the song.",
  "service-full": "Every room is in use. Try again later, once another room has ended.",
  "stale-confirmation": "Something has changed. Check it, then try again.",
  "stale-play": "That song is already over.",
  "start-failed": "The room could not be started. Try again.",
  "start-failed-after-sleep": "Your other room is asleep, but this one could not start. Try again.",
  "timed-out": "No answer from the speaker. Try again.",
  "too-few-guests": "Too few guests to vote. Ask the owner to skip.",
  "too-many-attempts": "Too many wrong codes. Wait a few minutes.",
  "too-many-players": "You have 10 speakers. Unpair one first.",
  "too-many-lookups": "Too many searches. Wait a minute.",
  "try-again": "Something went wrong. Try again.",
  "vote-closed": "The vote is over.",
  "vote-running": "Someone else started a vote. Choose below.",
  "wrong-code": "That code is not right. Use the newest one the player shows.",
};

export function wordsFor(reason: string): string {
  return Object.hasOwn(words, reason) ? words[reason as Reason] : words["try-again"];
}
