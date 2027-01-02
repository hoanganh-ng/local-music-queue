import type { EpochMs } from "./ids.ts";
import { AUTO_QUEUE_IDLE_MS, PLAYER_AWAY_MS, ROOM_INACTIVE_MS } from "./limits.ts";

type Deadline = {
  readonly at: EpochMs;
  readonly kind: "sleep" | "close-vote" | "fail-start" | "rest-auto-queue";
};

/** When the room falls asleep if the speaker stays away. Null while the speaker is there. */
export function sleepsWithoutSpeakerAt(state: {
  lastActivityAt: EpochMs;
  playerLostAt: EpochMs | null;
}): EpochMs | null {
  const { lastActivityAt, playerLostAt } = state;
  if (playerLostAt === null) return null;
  return Math.min(playerLostAt + PLAYER_AWAY_MS, lastActivityAt + ROOM_INACTIVE_MS);
}

export function nextRoomDeadline(state: {
  lastActivityAt: EpochMs;
  playerLostAt: EpochMs | null;
  voteClosesAt: EpochMs | null;
  startDeadline: EpochMs | null;
  autoQueueAwake: boolean;
}): Deadline {
  const { lastActivityAt, playerLostAt, voteClosesAt, startDeadline, autoQueueAwake } = state;
  let next: Deadline = { kind: "sleep", at: lastActivityAt + ROOM_INACTIVE_MS };
  // Visit equal deadlines in the order they must take effect.
  if (playerLostAt !== null && playerLostAt + PLAYER_AWAY_MS < next.at) {
    next = { kind: "sleep", at: playerLostAt + PLAYER_AWAY_MS };
  }
  if (voteClosesAt !== null && voteClosesAt < next.at) {
    next = { kind: "close-vote", at: voteClosesAt };
  }
  if (playerLostAt === null && startDeadline !== null && startDeadline < next.at) {
    next = { kind: "fail-start", at: startDeadline };
  }
  if (autoQueueAwake && lastActivityAt + AUTO_QUEUE_IDLE_MS < next.at) {
    next = { kind: "rest-auto-queue", at: lastActivityAt + AUTO_QUEUE_IDLE_MS };
  }
  return next;
}
