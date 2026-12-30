import type { EpochMs } from "./ids.ts";
import { LOOKUP_WINDOW_MS, LOOKUPS_PER_WINDOW } from "./limits.ts";

/** Returns the times to keep, including this one, or null when the limit is reached. */
export function takeLookupSlot(asked: readonly EpochMs[], now: EpochMs): EpochMs[] | null {
  const recent = asked.filter((time) => time > now - LOOKUP_WINDOW_MS);
  return recent.length >= LOOKUPS_PER_WINDOW ? null : [...recent, now];
}
