import type { EpochMs } from "./ids.ts";
import { AUTO_QUEUE_IDLE_MS, PLAYER_AWAY_MS, ROOM_INACTIVE_MS } from "./limits.ts";
import type { EndReason } from "./room-event.ts";

type Deadline = { readonly at: EpochMs } & (
  | { readonly kind: "end"; readonly reason: Exclude<EndReason, "owner-ended"> }
  | { readonly kind: "close-vote" | "fail-start" | "rest-auto-queue" }
);

export function nextRoomDeadline(state: {
  lastActivityAt: EpochMs;
  playerLostAt: EpochMs | null;
  voteClosesAt: EpochMs | null;
  startDeadline: EpochMs | null;
  autoQueueAwake: boolean;
}): Deadline {
  const { lastActivityAt, playerLostAt, voteClosesAt, startDeadline, autoQueueAwake } = state;
  let next: Deadline = { kind: "end", reason: "inactive", at: lastActivityAt + ROOM_INACTIVE_MS };
  // Visit equal deadlines in the order they must take effect.
  if (playerLostAt !== null && playerLostAt + PLAYER_AWAY_MS < next.at) {
    next = { kind: "end", reason: "player-away", at: playerLostAt + PLAYER_AWAY_MS };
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
