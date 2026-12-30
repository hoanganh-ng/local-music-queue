import type { EpochMs, PersonId } from "../domain/ids.ts";
import type { MembersSnapshot } from "../domain/members.ts";
import type { RoomEvent } from "../domain/room-event.ts";
import type { LogEntry } from "../ports/room-store.ts";

export type LogLine = {
  readonly cursor: number;
  readonly at: EpochMs;
  readonly type: RoomEvent["type"];
  readonly who: string | null; // a display name, because person IDs stay in the cloud
};

export function toLogLine(entry: LogEntry, members: MembersSnapshot): LogLine {
  const { cursor, at, event } = entry;
  const person = actorOf(event);
  const who = members.members.find((member) => member.id === person)?.name ?? null;
  return { cursor, at, type: event.type, who };
}

function actorOf(event: RoomEvent): PersonId | "vote" | null {
  if (event.type === "joined") return event.person;
  return "by" in event ? event.by : null;
}
