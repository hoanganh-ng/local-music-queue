import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useLayoutEffect } from "preact/hooks";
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
  useSeenHeight(isOpen);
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

/** A phone's keyboard covers the bottom of a page without changing the page's height, so the
    panel is told how much of the screen can still be seen. */
function useSeenHeight(isOpen: boolean) {
  useLayoutEffect(() => {
    const seen = window.visualViewport;
    if (!isOpen || !seen) return;
    const { style } = document.documentElement;
    // Times the scale, so that zooming in does not shrink the panel.
    const tell = () => style.setProperty("--seen", `${Math.round(seen.height * seen.scale)}px`);
    tell();
    seen.addEventListener("resize", tell);
    return () => {
      seen.removeEventListener("resize", tell);
      style.removeProperty("--seen");
    };
  }, [isOpen]);
}
