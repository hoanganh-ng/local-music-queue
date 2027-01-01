import type { AutoQueueSnapshot } from "./auto-queue.ts";
import type { EpochMs } from "./ids.ts";
import type { PlaybackSnapshot } from "./playback.ts";
import type { VideoId } from "./song.ts";

export type AfterQueue = "similar-songs" | "needs-a-song" | "nothing-found" | "resting" | "stops";

/** True when some seed has not been asked for since a pick last worked or a person added a song. */
export function seedNotTriedYet(autoQueue: AutoQueueSnapshot, seeds: readonly VideoId[]): boolean {
  const tried = autoQueue.triedSeeds ?? [];
  return seeds.some((seed) => !tried.includes(seed));
}

export function mayAskAutoPick(
  autoQueue: AutoQueueSnapshot,
  playback: PlaybackSnapshot,
  playerLostAt: EpochMs | null,
): boolean {
  const awake = autoQueue.isEnabled && !autoQueue.isResting;
  const ready = playerLostAt === null && playback.pausedBecause !== "failures";
  const idle = playback.queue.entries.length === 0 && autoQueue.askedPick === null;
  return awake && ready && idle && seedNotTriedYet(autoQueue, playback.history.seeds);
}

/** Pages hold no rules: this is what comes after the queue. */
export function afterQueue(autoQueue: AutoQueueSnapshot, playback: PlaybackSnapshot): AfterQueue {
  if (!autoQueue.isEnabled) return "stops";
  if (autoQueue.isResting) return "resting";
  if (autoQueue.askedPick !== null || seedNotTriedYet(autoQueue, playback.history.seeds)) {
    return "similar-songs";
  }
  if (mayBecomeSeed(playback, autoQueue.triedSeeds ?? [])) return "similar-songs";
  if (playback.history.seeds.length === 0) return "needs-a-song";
  return "nothing-found";
}

function mayBecomeSeed(playback: PlaybackSnapshot, tried: readonly VideoId[]): boolean {
  const { queue, current, history } = playback;
  const entries = [...queue.entries];
  if (current !== null && !current.hasStarted) entries.push(current.entry);
  // A song skipped or failed before never becomes a seed, and one tried already gets no second turn.
  return entries.some(
    ({ addedBy, song: { videoId } }) =>
      addedBy !== "auto" && !history.rejected.includes(videoId) && !tried.includes(videoId),
  );
}
