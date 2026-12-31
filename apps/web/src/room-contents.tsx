import type { RoomView, SongView } from "@lmq/core/usecases/room-view.ts";
import { useState } from "preact/hooks";
import { AddSong } from "./add-song.tsx";
import type { RoomConnection, RoomState } from "./room-connection.ts";
import { wordsFor } from "./wording.ts";

type Props = { connection: RoomConnection; view: RoomView; copy: (text: string) => Promise<void> };

export function RoomContents({ connection, view, copy }: Props) {
  const state = connection.state;
  return (
    <main>
      <a href="/">Home</a>
      <h1>Room {view.code}</h1>
      <CopyLink code={view.code} copy={copy} />
      <Messages state={state} view={view} />
      <section>
        <h2>Now playing</h2>
        {view.current === null ? (
          <p>Nothing is playing.</p>
        ) : (
          <p>
            {view.current.isStarting && "Starting: "}
            {described(view.current)}
          </p>
        )}
      </section>
      <section>
        <h2>Waiting</h2>
        {view.waiting.length === 0 ? (
          <p>No songs are waiting. Add one.</p>
        ) : (
          <ol>
            {view.waiting.map((song) => (
              <li key={song.entry}>{described(song)}</li>
            ))}
          </ol>
        )}
      </section>
      <AddSong connection={connection} view={view} />
      {view.actions.includes("end-room") && (
        <EndRoom isEnding={state.unanswered.includes("end-room")} end={() => connection.end()} />
      )}
    </main>
  );
}

function described({ song, addedBy }: SongView): string {
  const by = addedBy === null ? "added automatically" : `added by ${addedBy}`;
  return `${song.title} (${song.channel}), ${by}`;
}

/** One live region, so that a screen reader hears what changes. */
function Messages({ state, view }: { state: RoomState; view: RoomView }) {
  const { status, lookup, refused } = state;
  let found = "";
  if (lookup?.status === "asking") found = "Looking up the song…";
  else if (lookup?.status === "failed") found = wordsFor(lookup.reason);
  else if (lookup?.status === "found" && lookup.videos.length === 0) found = "Nothing was found.";
  return (
    <div role="status">
      {status === "connecting" && <p>Connection lost. Reconnecting…</p>}
      {!view.isSpeakerOnline && <p>The speaker is offline, so songs cannot be looked up.</p>}
      {view.pausedBecause === "owner" && <p>Paused by the owner.</p>}
      {view.pausedBecause === "failures" && (
        <p>
          Playback paused after three failed songs. The owner can end this room and start a new one.
        </p>
      )}
      {refused !== null && <p>{wordsFor(refused.reason)}</p>}
      {found !== "" && <p>{found}</p>}
    </div>
  );
}

function CopyLink({ code, copy }: { code: string; copy: Props["copy"] }) {
  const [shown, setShown] = useState<"copied" | "link" | null>(null);
  const link = `${window.location.origin}/r/${code}`;
  const onClick = () =>
    copy(link).then(
      () => setShown("copied"),
      () => setShown("link"),
    );
  return (
    <p>
      <button type="button" onClick={onClick}>
        Copy link
      </button>{" "}
      <span role="status">
        {shown === "copied" && "Link copied."}
        {shown === "link" && `Copy this link: ${link}`}
      </span>
    </p>
  );
}

function EndRoom({ isEnding, end }: { isEnding: boolean; end: () => void }) {
  const [isAsking, setAsking] = useState(false);
  return (
    <section>
      <h2>End the room</h2>
      {isAsking ? (
        <>
          <p>This stops the music and removes the room for everyone.</p>
          <button type="button" disabled={isEnding} onClick={end}>
            Yes, end the room
          </button>{" "}
          <button type="button" disabled={isEnding} onClick={() => setAsking(false)}>
            Keep the room
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setAsking(true)}>
          End room
        </button>
      )}
    </section>
  );
}
