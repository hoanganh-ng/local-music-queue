import type { PlayView, RoomView } from "@lmq/core/usecases/room-view.ts";
import { channelAndWho } from "./added-by.ts";
import type { Environment } from "./environment.ts";
import { pictureAddress } from "./picture-address.ts";
import type { RoomConnection } from "./room-connection.ts";
import { Sleeves } from "./sleeves.tsx";
import { SongPicture } from "./song-picture.tsx";
import { SongProgress } from "./song-progress.tsx";

type Props = { connection: RoomConnection; view: RoomView; environment: Environment };

export function CurrentSong({ connection, view, environment }: Props) {
  const { current } = view;
  return (
    <section class="now" aria-label="Now playing">
      {current === null ? (
        <NothingPlaying view={view} isConnected={connection.state.status === "open"} />
      ) : (
        <>
          <Haze current={current} />
          <div class="song-top">
            <SongPicture videoId={current.song.videoId} size="large" />
            <div class="what">
              <h1>{current.song.title}</h1>
              <p>{channelAndWho(current)}</p>
            </div>
          </div>
          <SongProgress
            key={current.play}
            play={current}
            isPaused={view.pausedBecause !== null}
            environment={environment}
            connection={connection}
          />
        </>
      )}
    </section>
  );
}

/** The same picture, blurred behind the song. It is decoration only. */
function Haze({ current }: { current: PlayView }) {
  const address = pictureAddress(current.song.videoId, "small");
  return <img key={address} class="haze" alt="" aria-hidden="true" src={address} />;
}

function NothingPlaying({ view, isConnected }: { view: RoomView; isConnected: boolean }) {
  const hasFailed = view.pausedBecause === "failures";
  const isReady = !hasFailed && view.isSpeakerOnline;
  return (
    <div class="first">
      {isReady && <Sleeves />}
      <h1>{hasFailed ? "The music has stopped" : "Pick a song"}</h1>
      {isReady && isConnected && <p>The speaker is ready. Whatever you add plays right away.</p>}
    </div>
  );
}
