import { useLayoutEffect, useRef } from "preact/hooks";

const logo = ".home-link";

/**
 * The header and the dock give way to each other when the width changes, and a focus in the one
 * that goes would be lost. It moves to what does the same in the other: the logo to the logo,
 * and a button to the one that `data-opens` says opens the same dialog. More stands for all of
 * the dock's buttons, and goes to the first.
 */
export function useFrameFocus(isNarrow: boolean, frame: preact.RefObject<HTMLDivElement | null>) {
  const wasNarrow = useRef(isNarrow);
  // Read while drawing, when the one that goes is still there.
  const held = document.activeElement;
  const sought = held !== null && frame.current?.contains(held) ? soughtFor(held) : null;

  useLayoutEffect(() => {
    const hasTurned = wasNarrow.current !== isNarrow;
    wasNarrow.current = isNarrow;
    const now = document.activeElement;
    // A focus that something else has taken meanwhile is left there.
    if (!hasTurned || sought === null || (now && now !== document.body && now !== held)) return;
    frame.current?.querySelector<HTMLElement>(sought)?.focus({ preventScroll: true });
  });
}

/** Where to find what does the same, or null for what has no counterpart. */
function soughtFor(held: Element): string | null {
  if (held.matches(logo)) return logo;
  const [first] = held.getAttribute("data-opens")?.split(" ") ?? [];
  return first === undefined ? null : `[data-opens~="${first}"]`;
}
