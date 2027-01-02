import { useState } from "preact/hooks";
import type { Environment } from "./environment.ts";

/** What became of the last press. A new object each time, so that a second press counts anew. */
export type Copying = { readonly isRefused: boolean } | null;

export function useCopy(copy: Environment["copy"]) {
  const [copying, setCopying] = useState<Copying>(null);
  const press = (text: string) =>
    copy(text).then(
      () => setCopying({ isRefused: false }),
      () => setCopying({ isRefused: true }),
    );
  return { copying, press, forget: () => setCopying(null) };
}
