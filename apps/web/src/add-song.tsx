import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import type { RoomConnection } from "./room-connection.ts";
import { submitted } from "./submitted.ts";

export function AddSong({ connection, view }: { connection: RoomConnection; view: RoomView }) {
  const { lookup, unanswered } = connection.state;
  if (!view.actions.includes("search")) return null;
  return (
    <section>
      <h2>Add a song</h2>
      <form
        onSubmit={(event) => {
          const link = submitted(event);
          if (link !== "") connection.ask(link);
        }}
      >
        <label>
          YouTube link <input type="url" autocomplete="off" required />
        </label>{" "}
        <button type="submit" disabled={!view.isSpeakerOnline || unanswered.includes("ask-link")}>
          Look up
        </button>
      </form>
      {lookup?.status === "found" && view.actions.includes("add-song") && (
        <ul>
          {lookup.videos.map((video) => (
            <li key={video.videoId}>
              {video.title} ({video.channel}){" "}
              <button
                type="button"
                disabled={unanswered.includes("add-song")}
                onClick={() => connection.add(video.videoId)}
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
