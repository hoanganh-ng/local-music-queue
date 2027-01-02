import type { PersonId, RoomId } from "../domain/ids.ts";
import { LOG_ENTRIES_KEPT, LOG_PAGE_SIZE } from "../domain/limits.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { type LogLine, toLogLine } from "./log-line.ts";
import type { RoomDeps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

export type ActivityRequest = {
  readonly room: RoomId;
  readonly person: PersonId;
  readonly before: number | null; // the oldest cursor the page has; null for the newest lines
};

type ActivityPage = { readonly lines: readonly LogLine[]; readonly hasOlder: boolean };

/** One page of the log, newest first. The only reader of the log, and not itself activity. */
export async function readActivity(
  deps: RoomDeps,
  { room: id, person, before }: ActivityRequest,
): Promise<Outcome<"room-ended" | "room-sleeping" | "not-a-member", ActivityPage>> {
  const checked = await runRoomEvent(
    deps,
    id,
    ({ room }): Outcome<"not-a-member"> =>
      room.roleOf(person) === null ? refuse("not-a-member") : { ok: true },
    ({ room, logCount }) => ({ members: room.members, logCount, end: logCount + 1 }),
  );
  if (!checked.ok) return checked;
  const { members, logCount, end } = checked;
  // Nothing newer than the names just read: a person who joins meanwhile is not among them.
  const entries = await deps.rooms.readLog(id, Math.min(before ?? end, end), LOG_PAGE_SIZE);
  const lines = entries.map((entry) => toLogLine(entry, members, person));
  return { ok: true, lines, hasOlder: hasOlderLines(lines, logCount) };
}

/** False for an empty page. Oldest kept cursor comes from the count, not from another row. */
function hasOlderLines(lines: readonly LogLine[], logCount: number): boolean {
  const oldestAnswered = lines.at(-1)?.cursor;
  if (oldestAnswered === undefined) return false;
  const oldestKept = Math.max(1, logCount - LOG_ENTRIES_KEPT + 1);
  return oldestAnswered > oldestKept;
}
