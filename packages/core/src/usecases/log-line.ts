import type { EpochMs, PersonId } from "../domain/ids.ts";
import type { MembersSnapshot } from "../domain/members.ts";
import type { QueueEntry } from "../domain/queue.ts";
import type { RoomEvent } from "../domain/room-event.ts";
import type { VideoId } from "../domain/song.ts";
import type { LogEntry } from "../ports/room-store.ts";
import { nameOf } from "./room-view.ts";

type SongTitle = { readonly title: string; readonly videoId: VideoId };

/**
 * The event with display names for people and only the titles of songs. What a vote did is by
 * null, because "vote" can also be someone's name.
 */
type Shown<Event> = Event extends unknown
  ? {
      readonly [Key in keyof Event]: Key extends "person" | "by"
        ? string | ("vote" extends Event[Key] ? null : never)
        : Key extends "entry"
          ? SongTitle
          : Key extends "type"
            ? Exclude<Event[Key], "vote-opened">
            : Event[Key];
    } & (Event extends { type: "vote-opened" }
      ? unknown
      : Event extends { person: PersonId } | { by: PersonId | "vote" }
        ? { readonly isMine: boolean }
        : unknown)
  : never;

/** Opening a vote is also a vote to skip, so its line says nothing about who did it. */
type VoteOpened = { readonly type: "vote-opened" };

export type LogLine = {
  readonly cursor: number;
  readonly at: EpochMs;
  readonly event: Shown<RoomEvent> | VoteOpened;
};

export function toLogLine(entry: LogEntry, members: MembersSnapshot, reader: PersonId): LogLine {
  const { cursor, at, event } = entry;
  return { cursor, at, event: shown(event, members, reader) };
}

// Every kind is listed, so that a new one cannot be shown before someone decides how.
function shown(event: RoomEvent, members: MembersSnapshot, reader: PersonId): LogLine["event"] {
  const name = (person: PersonId) => nameOf(members, person);
  const own = (person: PersonId) => person === reader;
  switch (event.type) {
    case "joined":
      return { type: event.type, person: name(event.person), isMine: own(event.person) };
    case "song-added":
    case "song-removed":
    case "song-moved":
      return {
        type: event.type,
        entry: songOf(event.entry),
        by: name(event.by),
        isMine: own(event.by),
      };
    case "auto-picked":
    case "song-started":
      return { type: event.type, entry: songOf(event.entry) };
    case "song-skipped": {
      const who =
        event.by === "vote"
          ? { by: null, isMine: false }
          : { by: name(event.by), isMine: own(event.by) };
      return { type: event.type, entry: songOf(event.entry), ...who };
    }
    case "song-failed":
      return { type: event.type, entry: songOf(event.entry), why: event.why };
    case "paused":
    case "resumed":
    case "room-woke":
      return { type: event.type, by: name(event.by), isMine: own(event.by) };
    case "vote-opened":
      return { type: event.type };
    case "vote-closed":
      return { type: event.type, result: event.result, totals: event.totals };
    case "auto-queue-switched":
      return {
        type: event.type,
        enabled: event.enabled,
        by: name(event.by),
        isMine: own(event.by),
      };
    case "auto-queue-rested":
    case "auto-queue-woke":
    case "paused-after-failures":
    case "player-lost":
    case "player-returned":
      return { type: event.type };
  }
}

function songOf({ song }: QueueEntry): SongTitle {
  return { title: song.title, videoId: song.videoId };
}
