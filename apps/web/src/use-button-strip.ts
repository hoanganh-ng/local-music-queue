import { useRef } from "preact/hooks";

/**
 * Where places in the chat are measured from: the frame around it, which stays where it is when
 * the chat makes room for the button's strip.
 */
export const topOf = (chat: HTMLElement) =>
  (chat.parentElement ?? chat).getBoundingClientRect().top;

const hasStrip = (chat: HTMLElement) => chat.querySelector(".older :focus-visible") !== null;

// About what a browser scrolls for an arrow key.
const stepPx = 40;

/**
 * The keyboard's focus takes Show older out of the scrolling area, onto a strip above it, which
 * is the style sheet's doing and moves no line. What that leaves to do is done here.
 */
export function useButtonStrip(
  box: preact.RefObject<HTMLElement | null>,
  /** False for a reader at the newest line, who stays there. */
  isHolding: () => boolean,
  /** Told after the chat was scrolled from here, so that the new place is the one kept. */
  moved: (chat: HTMLElement) => void,
) {
  const isPinned = useRef(false);

  // A reader's first whole line may now be behind the strip, and is brought out, once.
  const clearOfButton = () => {
    const chat = box.current;
    if (chat === null) return;
    const wasPinned = isPinned.current;
    isPinned.current = hasStrip(chat);
    if (wasPinned || !isPinned.current || !isHolding()) return;
    bringOut(chat);
    moved(chat);
  };
  // A browser scrolls what is around the focused element, and the chat is not around the button
  // while that stands on its strip. Passed on before that too: the first key after a click brings
  // the strip, and a scroll the browser has already begun can be cut short by it.
  const scrollFromButton = (event: KeyboardEvent) => {
    const chat = box.current;
    if (chat === null || event.target === chat) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const to = scrolledBy(event.key, chat);
    if (to === null) return;
    event.preventDefault();
    chat.scrollTop = to;
    // At once: the strip may resize the chat first, and the old place would be put back.
    moved(chat);
    // The reader chose this place, so no line is brought out of it when the key is let go.
    isPinned.current = true;
  };
  // Nothing moves when the strip goes, so there is only the fact to note.
  const unpin = () => {
    isPinned.current = false;
  };

  // A key let go, too: after a click, the first one can bring the focus ring and with it the strip.
  return {
    onfocusin: clearOfButton,
    onfocusout: unpin,
    onKeyDown: scrollFromButton,
    onKeyUp: clearOfButton,
  };
}

/**
 * Scrolls up until the first thing to read that was whole is below the chat's top. A time, a name
 * and a message each count by itself: one of them may be in view while the one above it is not.
 */
function bringOut(chat: HTMLElement): void {
  const { top } = chat.getBoundingClientRect();
  // One at the very edge may be a fraction of a pixel out, as a browser rounds.
  const edge = topOf(chat) - 0.5;
  const whole = [...chat.querySelectorAll("time, .who, [data-cursor]")].find(
    (read) => read.getBoundingClientRect().top >= edge,
  );
  const hidden = whole === undefined ? 0 : top - whole.getBoundingClientRect().top;
  if (hidden > 0) chat.scrollTop -= hidden;
}

/** Where a scroll key leads, or null for any other key. */
function scrolledBy(key: string, chat: HTMLElement): number | null {
  const { scrollTop, scrollHeight, clientHeight } = chat;
  const page = clientHeight - stepPx;
  if (key === "Home") return 0;
  if (key === "End") return scrollHeight;
  const by = { ArrowUp: -stepPx, ArrowDown: stepPx, PageUp: -page, PageDown: page }[key];
  return by === undefined ? null : scrollTop + by;
}
