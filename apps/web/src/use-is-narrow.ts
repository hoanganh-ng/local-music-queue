import { useLayoutEffect, useState } from "preact/hooks";

// The style sheets break at the same width.
const narrow = "(max-width: 860px)";

/** Whether the page is one column, as on a phone. The one place that knows. */
export function useIsNarrow(): boolean {
  const [isNarrow, setNarrow] = useState(() => window.matchMedia(narrow).matches);
  useLayoutEffect(() => {
    const query = window.matchMedia(narrow);
    const tell = () => setNarrow(query.matches);
    // It may have changed between the first draw and now.
    tell();
    query.addEventListener("change", tell);
    return () => query.removeEventListener("change", tell);
  }, []);
  return isNarrow;
}
