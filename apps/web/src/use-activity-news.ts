import { useRef } from "preact/hooks";
import { isByAnother } from "./log-words.ts";
import type { RoomState } from "./room-connection.ts";

/**
 * Whether another person did something that the reader has not had in front of them, counted from
 * when the page opened. `isSeen` is whether the chat can be seen now.
 */
export function useActivityNews(state: RoomState, isSeen: boolean): boolean {
  const { activity, activitySince, who } = state;
  const seen = useRef({ who, upTo: 0 });
  if (seen.current.who !== who) seen.current = { who, upTo: 0 };
  // Until the first list, nothing is known to be new.
  if (activitySince === null) return false;
  if (isSeen) seen.current.upTo = activity.lines.at(-1)?.cursor ?? 0;
  const from = Math.max(activitySince, seen.current.upTo);
  return activity.lines.some((line) => line.cursor > from && isByAnother(line));
}
