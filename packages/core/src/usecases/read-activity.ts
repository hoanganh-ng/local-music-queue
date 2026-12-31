import type { PersonId, RoomId } from "../domain/ids.ts";
import { LOG_PAGE_SIZE } from "../domain/limits.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { type LogLine, toLogLine } from "./log-line.ts";
import type { RoomDeps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

export type ActivityRequest = {
  readonly room: RoomId;
  readonly person: PersonId;
  readonly before: number | null; // the oldest cursor the page has; null for the newest lines
};

/** One page of the log, newest first. The only reader of the log, and not itself activity. */
export async function readActivity(
  deps: RoomDeps,
  { room: id, person, before }: ActivityRequest,
): Promise<Outcome<"room-ended" | "not-a-member", { readonly lines: readonly LogLine[] }>> {
  const checked = await runRoomEvent(
    deps,
    id,
    ({ room }): Outcome<"not-a-member"> =>
      room.roleOf(person) === null ? refuse("not-a-member") : { ok: true },
    ({ room, logCount }) => ({ members: room.members, end: logCount + 1 }),
  );
  if (!checked.ok) return checked;
  const { members, end } = checked;
  // Nothing newer than the names just read: a person who joins meanwhile is not among them.
  const entries = await deps.rooms.readLog(id, Math.min(before ?? end, end), LOG_PAGE_SIZE);
  return { ok: true, lines: entries.map((entry) => toLogLine(entry, members)) };
}
