import type { PersonId } from "./ids.ts";
import type { QueueEntry } from "./queue.ts";
import type { Choice, VoteTotals } from "./skip-vote.ts";

export type EndReason = "owner-ended" | "player-away" | "inactive";

export type RoomEvent =
  | { readonly type: "joined"; readonly person: PersonId }
  | {
      readonly type: "song-added" | "song-removed" | "song-moved";
      readonly entry: QueueEntry;
      readonly by: PersonId;
    }
  | { readonly type: "auto-picked" | "song-started"; readonly entry: QueueEntry }
  | { readonly type: "song-skipped"; readonly entry: QueueEntry; readonly by: PersonId | "vote" }
  | { readonly type: "song-failed"; readonly entry: QueueEntry; readonly why: string }
  | { readonly type: "paused" | "resumed" | "vote-opened"; readonly by: PersonId }
  | { readonly type: "vote-closed"; readonly result: Choice; readonly totals: VoteTotals }
  | { readonly type: "auto-queue-switched"; readonly enabled: boolean; readonly by: PersonId }
  | {
      readonly type:
        | "auto-queue-rested"
        | "auto-queue-woke"
        | "paused-after-failures"
        | "player-lost"
        | "player-returned";
    };

export type Events = { readonly events: readonly RoomEvent[] };
