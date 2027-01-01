import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";
import { onePress } from "./one-press.ts";
import { OpeningButton } from "./opening-button.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { Volume } from "./volume.tsx";

type Props = { connection: RoomConnection; view: RoomView; environment: Environment };

/**
 * Pause or resume, skip and volume. It stays in one place whatever the music does, so that the
 * button keeps the focus when Pause becomes Resume.
 */
export function OwnerControls({ connection, view, environment }: Props) {
  const { current, pausedBecause, actions } = view;
  if (current === null && pausedBecause === null) return null;
  const canPause = actions.includes("control-playback");
  const canSkip = actions.includes("skip-directly");
  if (!canPause && !canSkip) return null;
  // Not for an offline speaker: the room keeps the wish for it.
  const isAway = connection.state.status === "connecting";
  const isPaused = pausedBecause !== null;
  const name = isPaused ? "Resume" : "Pause";
  const play = current?.play ?? null;
  const toggle = onePress(() => {
    if (isAway) return;
    if (isPaused) connection.resume(play);
    else connection.pause(play);
  });
  const skip = onePress(() => {
    if (!isAway && play !== null) connection.skip(play);
  });
  return (
    <div class="controls">
      {/* First, as it stands on the left. */}
      {canPause && current !== null && (
        <Volume
          connection={connection}
          volume={view.volume}
          isAway={isAway}
          later={environment.later}
        />
      )}
      {canPause && (
        <button
          type="button"
          class="btn main big"
          aria-label={name}
          title={name}
          aria-disabled={isAway || undefined}
          {...toggle}
        >
          <Icon name={isPaused ? "play" : "pause"} />
        </button>
      )}
      {canSkip && current !== null && (
        <OpeningButton
          icon="skip"
          // The same button while a vote runs, so that it keeps the focus.
          words={view.vote === null ? "Skip" : "Skip now"}
          isOff={isAway}
          {...skip}
        />
      )}
    </div>
  );
}
