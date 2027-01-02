import type { EpochMs } from "@lmq/core/domain/ids.ts";

// The reader's own way of writing the time, in their own time zone.
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export const timeOfDay = (at: EpochMs): string => clock.format(at);

// In English, like the sentence around it.
const weekday = new Intl.DateTimeFormat("en", { weekday: "long" });

/** "at 18:40" today, "on Tuesday at 18:40" on another day of the coming week. */
export function dayAndTime(at: EpochMs, now: number): string {
  const isToday = new Date(at).toDateString() === new Date(now).toDateString();
  return isToday ? `at ${timeOfDay(at)}` : `on ${weekday.format(at)} at ${timeOfDay(at)}`;
}

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });

/** "1 February", in English. */
export function dayOf(at: EpochMs): string {
  return day.format(at);
}
