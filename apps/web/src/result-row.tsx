import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { Icon } from "./icon.tsx";
import type { Lookup } from "./page-actions.ts";
import { timeText } from "./progress.ts";
import type { RoomConnection } from "./room-connection.ts";
import { SongPicture } from "./song-picture.tsx";

type Video = Extract<Lookup, { status: "found" }>["videos"][number];
type Props = {
  video: Video;
  connection: RoomConnection;
  view: RoomView;
  why: string | null;
};

export function ResultRow({ video, connection, view, why }: Props) {
  const { videoId, title, channel, durationSeconds } = video;
  const { lookup, unanswered } = connection.state;
  const isAdded = lookup?.status === "found" && lookup.added.includes(videoId);
  const place = view.waiting.findIndex((each) => each.song.videoId === videoId) + 1;
  const length = durationSeconds === null ? "" : `, ${timeText(durationSeconds)}`;
  let about = `${channel}${length}`;
  if (isAdded) about = place === 0 ? "Added" : `Added, ${ordinal(place)} in line`;
  const isOff = isAdded || view.ownWaiting.count >= view.ownWaiting.limit;
  return (
    <li>
      <SongPicture videoId={videoId} size="small" />
      <div class="words">
        <strong>{title}</strong>
        <span>{about}</span>
        {why !== null && <span class="why">{why}</span>}
      </div>
      {view.actions.includes("add-song") && (
        // One button in both states, so that the focus stays on it.
        <button
          type="button"
          class={isAdded ? "btn round" : "btn round main"}
          aria-label={`${isAdded ? "Added" : "Add"} ${title}`}
          title={isAdded ? "Added" : "Add"}
          // Never `disabled`: the room fills the limit before it answers, and the focus would go.
          aria-disabled={isOff || unanswered.includes("add-song") || undefined}
          onClick={() => {
            if (!isOff) connection.add(videoId);
          }}
        >
          <Icon name={isAdded ? "done" : "add"} />
        </button>
      )}
    </li>
  );
}

function ordinal(place: number): string {
  const teen = place % 100 >= 11 && place % 100 <= 13;
  const ending = teen ? "th" : (["st", "nd", "rd"][(place % 10) - 1] ?? "th");
  return `${place}${ending}`;
}
