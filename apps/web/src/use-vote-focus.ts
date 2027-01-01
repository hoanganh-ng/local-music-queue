import { useLayoutEffect, useRef } from "preact/hooks";

/**
 * A phone and a laptop have the running vote as different elements, and a browser may drop a
 * focus there before the page hears of the new width. So the last focus is remembered: in a vote
 * it moves to the same choice, and where results would cover the vote, to the field.
 */
export function useVoteFocus(
  isNarrow: boolean,
  isCovered: boolean,
  field: preact.RefObject<HTMLInputElement | null>,
) {
  const last = useLastFocus();
  const wasNarrow = useRef(isNarrow);
  // Read while drawing, before anything else moves the focus.
  const before = last.current;

  useLayoutEffect(() => {
    const hasTurned = wasNarrow.current !== isNarrow;
    wasNarrow.current = isNarrow;
    const wasInVote = hasTurned && before?.closest(".vote");
    if (isCovered) {
      if (wasInVote || document.activeElement?.closest(".vote")) field.current?.focus();
    } else if (wasInVote) {
      const choice = before?.classList.contains("is-keep") ? "keep" : "skip";
      const room = field.current?.closest(".room");
      room?.querySelector<HTMLElement>(`button.side.is-${choice}`)?.focus();
    }
  });
}

/** What had the focus last, unless a press has since gone elsewhere. */
function useLastFocus() {
  const last = useRef<Element | null>(null);
  useLayoutEffect(() => {
    last.current = document.activeElement;
    const onFocus = (event: Event) => {
      last.current = event.target instanceof Element ? event.target : null;
    };
    const onPress = (event: Event) => {
      if (!event.composedPath().includes(last.current as EventTarget)) last.current = null;
    };
    document.addEventListener("focusin", onFocus);
    document.addEventListener("pointerdown", onPress, true);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("pointerdown", onPress, true);
    };
  }, []);
  return last;
}
