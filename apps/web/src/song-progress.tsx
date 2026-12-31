import type { PlayView } from "@lmq/core/usecases/room-view.ts";
import { useLayoutEffect, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { elapsedSeconds, timeText } from "./progress.ts";
import type { RoomConnection } from "./room-connection.ts";

type Props = {
  play: PlayView;
  isPaused: boolean;
  environment: Environment;
  connection: RoomConnection;
};

/** Draws itself once a second, so that the rest of the page is left alone. */
export function SongProgress({ play, isPaused, environment, connection }: Props) {
  const cloudNow = environment.now() + connection.state.cloudAheadMs;
  // Also while the speaker or the room cannot be heard from: the song may well keep playing.
  // This computer's clock may seem behind the moment of measuring, which must take nothing away.
  const elapsed = elapsedSeconds(play, isPaused, Math.max(cloudNow, play.measuredAt));
  const length = play.song.durationSeconds;
  const isMoving = !play.isStarting && !isPaused && (length === null || elapsed < length);
  useEverySecond(environment, isMoving);

  let told = play.isStarting ? "Starting" : timeText(elapsed);
  if (isPaused) told += ", paused by the owner";
  if (length === null) {
    return (
      <div class="time">
        <span>{told}</span>
      </div>
    );
  }
  return (
    <div
      class="progress"
      role="progressbar"
      aria-label="Song progress"
      aria-valuemin={0}
      aria-valuemax={length}
      aria-valuenow={Math.floor(elapsed)}
      aria-valuetext={
        play.isStarting ? `Starting, ${timeText(length)}` : `${told} of ${timeText(length)}`
      }
    >
      <div class="bar">
        <i style={{ width: `${length === 0 ? 0 : (elapsed / length) * 100}%` }} />
      </div>
      <div class="time">
        <span>{told}</span>
        <span>{timeText(length)}</span>
      </div>
    </div>
  );
}

function useEverySecond(environment: Environment, isWanted: boolean): void {
  const [, setSeconds] = useState(0);
  useLayoutEffect(() => {
    if (!isWanted) return;
    let cancel: () => void;
    const wait = () => {
      cancel = environment.later(1000, () => {
        setSeconds((seconds) => seconds + 1);
        wait();
      });
    };
    wait();
    return () => cancel();
  }, [environment, isWanted]);
}
