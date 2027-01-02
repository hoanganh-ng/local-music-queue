import type {
  CommandId,
  ConnectionId,
  EntryId,
  EpochMs,
  PairingId,
  PersonId,
  RoomId,
} from "../domain/ids.ts";
import type { PlayerName } from "../domain/player-name.ts";
import type { RoomSnapshot } from "../domain/room.ts";
import type { RoomEvent } from "../domain/room-event.ts";
import type { FoundVideo, VideoId } from "../domain/song.ts";

export type PersonLookup = {
  readonly kind: "person";
  readonly videoId: VideoId | null; // the one video a link asked for; null for a search
  readonly id: CommandId; // the command that asked for it
  readonly person: PersonId;
  readonly order: number; // from lookupCount, because two requests can share a clock reading
  readonly due: EpochMs;
};
export type MixLookup = { readonly kind: "mix"; readonly id: EntryId; readonly due: EpochMs };
export type Lookup = PersonLookup | MixLookup;

export type ResultSet = {
  readonly person: PersonId;
  readonly lookup: CommandId;
  readonly order: number;
  readonly keptUntil: EpochMs;
  readonly videos: readonly FoundVideo[];
};

export type RoomRecord = {
  readonly room: RoomSnapshot;
  readonly pairing: PairingId; // fixed for the room's life: a changed pairing ends the room
  // What the Registry calls the player. Missing in a room saved before names.
  readonly name?: PlayerName | null;
  readonly player: ConnectionId | null; // null while the speaker is offline
  readonly hasHadPlayer: boolean;
  readonly commandNumber: number;
  readonly lookupCount: number;
  readonly positionReport: number; // newest accepted from the current player connection
  readonly logCount: number; // cursor of the newest log entry
  readonly lookups: readonly Lookup[];
  readonly results: readonly ResultSet[]; // at most one per person
  readonly askedAt: readonly (readonly [PersonId, readonly EpochMs[]])[];
  readonly commands: readonly CommandId[]; // newest COMMANDS_REMEMBERED accepted
  readonly isClosing: boolean;
  // Both are missing in a room saved before sleeping rooms.
  readonly turn?: number; // 1 if missing. Even means asleep: nothing else says so.
  readonly holdsPlace?: boolean; // asleep, but the Registry has not freed its place yet
};

export type LogEntry = {
  readonly cursor: number;
  readonly at: EpochMs;
  readonly event: RoomEvent;
};

export type RoomChange<R> = {
  readonly save: { readonly record: RoomRecord; readonly log: readonly LogEntry[] } | null;
  readonly wakeAt: EpochMs | null;
  readonly reply: R;
};

/**
 * `change` runs one at a time per room. The record, log entries and wake-up are stored together or
 * not at all; on failure it rejects. `wakeAt` replaces the wake-up even when `save` is null. The
 * log keeps the newest LOG_ENTRIES_KEPT.
 */
export type RoomStore = {
  change<R>(id: RoomId, apply: (record: RoomRecord | null) => RoomChange<R>): Promise<R>;
  /** Removes the record, log and wake-up; harmless if already gone. */
  remove(id: RoomId): Promise<void>;
  /** Newest first. */
  readLog(id: RoomId, before: number | null, limit: number): Promise<readonly LogEntry[]>;
};
