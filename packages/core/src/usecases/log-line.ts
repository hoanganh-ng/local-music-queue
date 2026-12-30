import type { EpochMs, PersonId } from "../domain/ids.ts";
import type { MembersSnapshot } from "../domain/members.ts";
import type { QueueEntry } from "../domain/queue.ts";
import type { RoomEvent } from "../domain/room-event.ts";
import type { LogEntry } from "../ports/room-store.ts";
import { nameOf } from "./room-view.ts";

/** The event with display names for people and only the titles of songs. */
type Shown<Event> = Event extends unknown
  ? {
      readonly [Key in keyof Event]: Key extends "person" | "by"
        ? string
        : Key extends "entry"
          ? { readonly title: string }
          : Key extends "type"
            ? Exclude<Event[Key], "vote-opened">
            : Event[Key];
    }
  : never;

/** Opening a vote is also a vote to skip, so its line says nothing about who did it. */
type VoteOpened = { readonly type: "vote-opened" };

export type LogLine = {
  readonly cursor: number;
  readonly at: EpochMs;
  readonly event: Shown<RoomEvent> | VoteOpened;
};

export function toLogLine(entry: LogEntry, members: MembersSnapshot): LogLine {
  const { cursor, at, event } = entry;
  return { cursor, at, event: shown(event, members) };
}

// Every kind is listed, so that a new one cannot be shown before someone decides how.
function shown(event: RoomEvent, members: MembersSnapshot): LogLine["event"] {
  const name = (person: PersonId) => nameOf(members, person);
  switch (event.type) {
    case "joined":
      return { type: event.type, person: name(event.person) };
    case "song-added":
    case "song-removed":
    case "song-moved":
      return { type: event.type, entry: titleOf(event.entry), by: name(event.by) };
    case "auto-picked":
    case "song-started":
      return { type: event.type, entry: titleOf(event.entry) };
    case "song-skipped": {
      const by = event.by === "vote" ? "vote" : name(event.by);
      return { type: event.type, entry: titleOf(event.entry), by };
    }
    case "song-failed":
      return { type: event.type, entry: titleOf(event.entry), why: event.why };
    case "paused":
    case "resumed":
      return { type: event.type, by: name(event.by) };
    case "vote-opened":
      return { type: event.type };
    case "vote-closed":
      return { type: event.type, result: event.result, totals: event.totals };
    case "auto-queue-switched":
      return { type: event.type, enabled: event.enabled, by: name(event.by) };
    case "auto-queue-rested":
    case "auto-queue-woke":
    case "paused-after-failures":
    case "player-lost":
    case "player-returned":
      return { type: event.type };
  }
}

function titleOf({ song }: QueueEntry): { readonly title: string } {
  return { title: song.title };
}
