import type { SongView } from "@lmq/core/usecases/room-view.ts";
import { channelAndWho } from "./added-by.ts";
import { Icon, type IconName } from "./icon.tsx";
import { SongPicture } from "./song-picture.tsx";

type Props = {
  entry: SongView;
  /** Absent for a song that cannot be moved. */
  arrows: { readonly isFirst: boolean; readonly isLast: boolean } | null;
  isAway: boolean; // the connection is lost
  isMoving: boolean; // a move has had no answer yet
  onMove: (step: -1 | 1) => void;
  onRemove: () => void;
};

export function QueueRow({ entry, arrows, isAway, isMoving, onMove, onRemove }: Props) {
  const { title, videoId } = entry.song;
  return (
    <li data-key={entry.entry} class={arrows === null ? undefined : "has-arrows"}>
      <SongPicture videoId={videoId} size="small" />
      <div class="words">
        <strong>{title}</strong>
        <span>{channelAndWho(entry)}</span>
      </div>
      {(arrows !== null || entry.canRemove) && (
        <div class="acts">
          {arrows !== null && (
            <>
              <RowButton
                icon="up"
                name={`Move ${title} up`}
                tip="Move up"
                isOff={isAway || isMoving || arrows.isFirst}
                press={() => onMove(-1)}
              />
              <RowButton
                icon="down"
                name={`Move ${title} down`}
                tip="Move down"
                isOff={isAway || isMoving || arrows.isLast}
                press={() => onMove(1)}
              />
            </>
          )}
          {entry.canRemove && (
            <RowButton
              icon="close"
              name={`Remove ${title}`}
              tip="Remove"
              isOff={isAway}
              press={onRemove}
            />
          )}
        </div>
      )}
    </li>
  );
}

type ButtonProps = {
  icon: IconName;
  name: string;
  tip: string;
  isOff: boolean;
  press: () => void;
};

function RowButton({ icon, name, tip, isOff, press }: ButtonProps) {
  return (
    <button
      type="button"
      class="btn plain round"
      data-kind={icon}
      aria-label={name}
      title={tip}
      // Never `disabled`, which would drop the focus.
      aria-disabled={isOff || undefined}
      // A held key would press again and again, on whichever row has the focus by then. Tab is
      // left alone, so a held Tab still moves on.
      onKeyDown={(e) => {
        if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
      }}
      onClick={(e) => {
        // The rows move after a press, so the second click of a quick pair would hit another
        // song. A key press counts 0 and a single click 1.
        if (!isOff && e.detail <= 1) press();
      }}
    >
      <Icon name={icon} />
    </button>
  );
}
