import type { EpochMs } from "@lmq/core/domain/ids.ts";

// The reader's own way of writing the time, in their own time zone.
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export const timeOfDay = (at: EpochMs): string => clock.format(at);
