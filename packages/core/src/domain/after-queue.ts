import type { AutoQueueSnapshot } from "./auto-queue.ts";
import type { EpochMs } from "./ids.ts";
import type { PlaybackSnapshot } from "./playback.ts";
import type { QueueEntry } from "./queue.ts";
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
  if (mayBecomeSeed(playback)) return "similar-songs";
  if (playback.history.seeds.length === 0) return "needs-a-song";
  return "nothing-found";
}

function mayBecomeSeed(playback: PlaybackSnapshot): boolean {
  const { rejected } = playback.history;
  if (playback.queue.entries.some((entry) => isFutureSeed(entry, rejected))) return true;
  const current = playback.current;
  return current !== null && !current.hasStarted && isFutureSeed(current.entry, rejected);
}

function isFutureSeed(entry: QueueEntry, rejected: readonly VideoId[]): boolean {
  // A song skipped or failed before never becomes a seed, so it promises nothing.
  return entry.addedBy !== "auto" && !rejected.includes(entry.song.videoId);
}
