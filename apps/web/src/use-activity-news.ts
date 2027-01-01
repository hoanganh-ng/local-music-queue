import type { RoomConnection } from "./room-connection.ts";

// One count for the tab and the drawer, which give way to each other when the width changes.
const seenBy = new WeakMap<RoomConnection, { who: string | null; upTo: number }>();

/**
 * Whether another person did something that the reader has not had in front of them, counted from
 * when the page opened. `isSeen` is whether the chat can be seen now.
 */
export function useActivityNews(connection: RoomConnection, isSeen: boolean): boolean {
  const { activity, activityByAnother, activitySince, who } = connection.state;
  let seen = seenBy.get(connection);
  if (seen?.who !== who) {
    seen = { who, upTo: 0 };
    seenBy.set(connection, seen);
  }
  // Until the first list, nothing is known to be new.
  if (activitySince === null) return false;
  if (isSeen) seen.upTo = activity.lines.at(-1)?.cursor ?? 0;
  return activityByAnother > Math.max(activitySince, seen.upTo);
}
