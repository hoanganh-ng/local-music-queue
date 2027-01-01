import { useLayoutEffect } from "preact/hooks";

type Area = preact.RefObject<HTMLDivElement | null>;

type Props = {
  isNarrow: boolean;
  isQueueOpen: boolean;
  bar: Area;
  queue: Area;
  activity: Area;
};

/**
 * Hands on a focus that a change of width would lose: from the tabs to the queue's heading on a
 * phone, and from that heading, or from a queue behind the other tab, to the open tab.
 */
export function useTabFocus({ isNarrow, isQueueOpen, bar, queue, activity }: Props) {
  // Read while drawing, when everything is still there.
  const held = document.activeElement;
  const isIn = (area: Area) => held !== null && area.current?.contains(held) === true;
  const wasInQueue = isIn(queue);
  // The queue's panel itself can be focused on a laptop only.
  const wasOutside = isIn(bar) || isIn(activity) || (held !== null && held === queue.current);

  useLayoutEffect(() => {
    const now = document.activeElement;
    // A focus that something else has taken meanwhile is left there.
    if (now !== null && now !== document.body && now !== held) return;
    const options = { preventScroll: true };
    if (isNarrow) {
      if (wasOutside) queue.current?.querySelector("h2")?.focus(options);
    } else if (wasInQueue && (!isQueueOpen || held?.isConnected === false)) {
      bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(options);
    }
  });
}
