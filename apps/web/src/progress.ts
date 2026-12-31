import type { PlayView } from "@lmq/core/usecases/room-view.ts";

/**
 * Where the song is, worked out here so that nobody has to send it. The time is the cloud's,
 * because it measured the position.
 */
export function elapsedSeconds(play: PlayView, isPaused: boolean, cloudNow: number): number {
  const since = play.isStarting || isPaused ? 0 : (cloudNow - play.measuredAt) / 1000;
  const length = play.song.durationSeconds ?? Number.POSITIVE_INFINITY;
  return Math.max(0, Math.min(play.positionSeconds + since, length));
}

/** Minutes and seconds, such as 4:31, with hours only when there are any. */
export function timeText(seconds: number): string {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const two = (part: number) => String(part).padStart(2, "0");
  const rest = two(whole % 60);
  return hours === 0 ? `${minutes}:${rest}` : `${hours}:${two(minutes)}:${rest}`;
}
