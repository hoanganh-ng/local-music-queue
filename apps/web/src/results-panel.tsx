import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { Icon } from "./icon.tsx";
import { isPanelOpen, panelWords } from "./panel-words.ts";
import { ResultRow } from "./result-row.tsx";
import type { RoomConnection } from "./room-connection.ts";

type Props = {
  connection: RoomConnection;
  view: RoomView;
  close: (isFocusWanted: boolean) => void;
};

export function ResultsPanel({ connection, view, close }: Props) {
  const state = connection.state;
  const isOpen = isPanelOpen(state);
  const words = panelWords(state, view.ownWaiting);
  const videos = state.lookup?.status === "found" ? state.lookup.videos : [];
  return (
    <div class={isOpen ? "results" : undefined}>
      {isOpen && (
        <div class="head">
          <h2>Results</h2>
          {/* A keyboard press has no click count. Its focus goes on to the field. */}
          <button
            type="button"
            class="btn plain round"
            aria-label="Close"
            title="Close"
            onClick={(e) => close(e.detail === 0)}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      {/* Always here, so that what appears in it is heard. */}
      <div role="status">
        {words.shown.map((line) => (
          <p class="hint" key={line}>
            {line}
          </p>
        ))}
        {words.spoken.map((line) => (
          <p class="spoken" key={line}>
            {line}
          </p>
        ))}
      </div>
      {videos.length > 0 && (
        <ul>
          {videos.map((video) => (
            <ResultRow
              key={video.videoId}
              video={video}
              connection={connection}
              view={view}
              why={words.atRow?.videoId === video.videoId ? words.atRow.words : null}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
