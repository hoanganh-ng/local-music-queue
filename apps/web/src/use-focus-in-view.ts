import { useEffect, useRef } from "preact/hooks";

/**
 * A change of width lays the page out anew, which can leave the keyboard's focus outside what its
 * area shows. It is brought into view, after whatever hands it on. A pointer's user stays put.
 */
export function useFocusInView(isNarrow: boolean) {
  const width = useRef(isNarrow);
  const isFollowed = useRef(false);
  // Read while drawing, when the focused element is still the one the person chose.
  if (width.current !== isNarrow) {
    width.current = isNarrow;
    isFollowed.current = document.activeElement?.matches(":focus-visible") === true;
  }

  // The width is listed so that this runs once for each change.
  useEffect(() => {
    if (!isFollowed.current) return;
    isFollowed.current = false;
    document.activeElement?.scrollIntoView({ block: "nearest" });
  }, [isNarrow]);
}
