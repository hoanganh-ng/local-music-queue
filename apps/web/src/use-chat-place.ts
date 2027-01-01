import { useLayoutEffect, useRef } from "preact/hooks";
import type { RoomConnection } from "./room-connection.ts";

/** Where the reader is: with the newest line, or by the lines in view and how far down each is. */
type Place = "newest" | readonly { readonly cursor: string; readonly offset: number }[];

// A chat goes when the window narrows, and comes back where it was.
const remembered = new WeakMap<RoomConnection, Place>();

// Close enough to the bottom to count as there, whatever a browser rounds.
const slackPx = 4;

/**
 * Keeps what the reader looks at where it is, while lines arrive and the chat changes its size.
 * A reader at the newest line stays with it. The browsers' own scroll anchoring is off in the
 * style sheet: not every one has it.
 */
export function useChatPlace(connection: RoomConnection) {
  const box = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const place = useRef<Place>(remembered.get(connection) ?? "newest");
  // Where the chat was left by us or last seen, and its size then.
  const leftAt = useRef<number | null>(null);
  const size = useRef("");

  /**
   * Reads the place, if the reader has scrolled. A browser also scrolls a chat whose size
   * changes, as one does for a moment while the window narrows: that is not the reader.
   */
  const note = () => {
    const chat = box.current;
    if (chat === null || chat.scrollTop === leftAt.current || sizeOf(chat) !== size.current) return;
    leftAt.current = chat.scrollTop;
    place.current = placeIn(chat);
  };
  const keep = () => {
    const chat = box.current;
    if (chat === null) return;
    // The reader may have scrolled and the browser not have said so yet.
    if (leftAt.current !== null) note();
    putBack(chat, place.current);
    leftAt.current = chat.scrollTop;
    size.current = sizeOf(chat);
  };

  useLayoutEffect(keep);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(keep);
    // The chat's own height, and that of its lines: a font that loads late changes it.
    if (box.current) observer.observe(box.current);
    if (content.current) observer.observe(content.current);
    return () => {
      observer.disconnect();
      remembered.set(connection, place.current);
    };
  }, []);

  return { box, content, onScroll: note };
}

const sizeOf = (chat: HTMLElement) => `${chat.clientWidth}x${chat.clientHeight}`;

function placeIn(chat: HTMLElement): Place {
  if (chat.scrollHeight - chat.clientHeight - chat.scrollTop <= slackPx) return "newest";
  const { top, bottom } = chat.getBoundingClientRect();
  const seen: Exclude<Place, string>[number][] = [];
  for (const line of chat.querySelectorAll<HTMLElement>("[data-cursor]")) {
    const rect = line.getBoundingClientRect();
    if (rect.top >= bottom) break;
    if (rect.bottom > top) {
      seen.push({ cursor: line.dataset.cursor ?? "", offset: rect.top - top });
    }
  }
  return seen;
}

function putBack(chat: HTMLElement, place: Place): void {
  if (place === "newest") {
    chat.scrollTop = chat.scrollHeight;
    return;
  }
  const { top } = chat.getBoundingClientRect();
  // The first of them that is still there: the oldest lines go when the room has too many.
  for (const { cursor, offset } of place) {
    const line = chat.querySelector(`[data-cursor="${cursor}"]`);
    if (line === null) continue;
    const moved = line.getBoundingClientRect().top - top - offset;
    if (moved !== 0) chat.scrollTop += moved;
    return;
  }
}
