import type { EpochMs } from "./ids.ts";
import { LOOKUP_WINDOW_MS, LOOKUPS_PER_WINDOW } from "./limits.ts";

/** The times that still count towards the limit. */
export function lookupsInWindow(asked: readonly EpochMs[], now: EpochMs): EpochMs[] {
  return asked.filter((time) => time > now - LOOKUP_WINDOW_MS);
}

/** Returns the times to keep, including this one, or null when the limit is reached. */
export function takeLookupSlot(asked: readonly EpochMs[], now: EpochMs): EpochMs[] | null {
  const recent = lookupsInWindow(asked, now);
  return recent.length >= LOOKUPS_PER_WINDOW ? null : [...recent, now];
}
