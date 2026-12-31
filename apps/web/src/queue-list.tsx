import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { channelAndWho } from "./added-by.ts";
import { SongPicture } from "./song-picture.tsx";
import { useSlide } from "./use-slide.ts";

export function QueueList({ view }: { view: RoomView }) {
  const list = useSlide();
  const { count, limit } = view.ownWaiting;
  return (
    <section>
      <div class="head">
        <h2>Up next</h2>
        <span class="count">
          You have {count} of {limit} waiting
        </span>
      </div>
      {view.waiting.length === 0 ? (
        <p class="none">Nothing is waiting. Add a song.</p>
      ) : (
        <ol class="queue" ref={list}>
          {view.waiting.map((entry) => (
            // By entry, because the same video can be waiting again later.
            <li key={entry.entry} data-key={entry.entry}>
              <SongPicture videoId={entry.song.videoId} size="small" />
              <div class="words">
                <strong>{entry.song.title}</strong>
                <span>{channelAndWho(entry)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
