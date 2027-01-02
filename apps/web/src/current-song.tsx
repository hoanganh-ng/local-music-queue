import type { PlayView, RoomView } from "@lmq/core/usecases/room-view.ts";
import { useLayoutEffect } from "preact/hooks";
import { channelAndWho } from "./added-by.ts";
import type { Environment } from "./environment.ts";
import { OwnerControls } from "./owner-controls.tsx";
import { pictureAddress } from "./picture-address.ts";
import { PlaybackLine } from "./playback-line.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { RoomName } from "./room-name.tsx";
import { KeptLine, SkipVote, VoteNews } from "./skip-vote.tsx";
import { Sleeves } from "./sleeves.tsx";
import { SongPicture } from "./song-picture.tsx";
import { SongProgress } from "./song-progress.tsx";
import { useMusicFocus } from "./use-kept-focus.ts";

type Props = {
  connection: RoomConnection;
  view: RoomView;
  environment: Environment;
  isNarrow: boolean;
  /** Whether results lie over this side. */
  isCovered: boolean;
  field: preact.RefObject<HTMLInputElement | null>;
  /** Where a phone's running vote stands. Its controls are this side's too. */
  voting: preact.RefObject<HTMLDivElement | null>;
};

export function CurrentSong(props: Props) {
  const { connection, view, environment, isNarrow } = props;
  const { current } = view;
  const isStill = current !== null && view.pausedBecause !== null;
  const side = useMusicFocus(props.voting);
  useCovered(side, props.isCovered, props.field);
  let look = isStill ? "now is-still" : "now";
  if (view.vote !== null) look += " is-voting";
  return (
    <section class={look} aria-label="Now playing" ref={side}>
      {/* Each part keeps its place here, so that the controls are never drawn anew. */}
      {/* A phone has the code in its header. */}
      {!isNarrow && <RoomName view={view} />}
      {current !== null && <Haze current={current} />}
      {current === null ? (
        <NothingPlaying view={view} isConnected={connection.state.status === "open"} />
      ) : (
        <div class="playing">
          <div class="song-top">
            {/* Its room is what the words and controls leave; the picture keeps its shape. */}
            <div class="pic">
              <SongPicture videoId={current.song.videoId} size="large" />
            </div>
            <div class="what">
              {/* Takes the focus when the control that had it is gone. */}
              <h1 tabIndex={-1}>{current.song.title}</h1>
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
        </div>
      )}
      <KeptLine kept={view.kept} />
      <OwnerControls connection={connection} view={view} environment={environment} />
      {/* Above the vote, which its words may point to. */}
      <PlaybackLine connection={connection} view={view} />
      <SkipVote
        connection={connection}
        view={view}
        environment={environment}
        isVoteApart={isNarrow}
      />
      <VoteNews view={view} />
    </section>
  );
}

/**
 * What the results cover cannot be used, and a focus there goes to the field first. What is said
 * to a screen reader is left alone, or a vote that opens meanwhile would not be heard.
 */
function useCovered(
  side: preact.RefObject<HTMLElement | null>,
  isCovered: boolean,
  field: preact.RefObject<HTMLInputElement | null>,
) {
  // After every draw, since parts come and go.
  useLayoutEffect(() => {
    const all = [...(side.current?.children ?? [])] as HTMLElement[];
    const parts = all.filter((each) => each.getAttribute("role") !== "status");
    if (isCovered && parts.some((each) => each.contains(document.activeElement))) {
      field.current?.focus();
    }
    for (const part of parts) part.inert = isCovered;
  });
}

/** The same picture, blurred behind the song. It is decoration only. */
function Haze({ current }: { current: PlayView }) {
  const address = pictureAddress(current.song.videoId, "small");
  // Cut to the panel by a holder of its own: where the panel scrolls, it would stretch that.
  return (
    <div class="haze-clip" aria-hidden="true">
      <img key={address} class="haze" alt="" aria-hidden="true" src={address} />
    </div>
  );
}

function NothingPlaying({ view, isConnected }: { view: RoomView; isConnected: boolean }) {
  const { pausedBecause } = view;
  const isReady = pausedBecause === null && view.isSpeakerOnline;
  const isAwaited = !view.isSpeakerOnline && view.waiting.length > 0;
  return (
    <div class="first">
      {isReady && <Sleeves />}
      <h1 tabIndex={-1}>{headings[pausedBecause ?? (isAwaited ? "away" : "none")]}</h1>
      {pausedBecause !== null && <p>{whatResumeDoes(view)}</p>}
      {isReady && isConnected && <p>The speaker is ready. Whatever you add plays right away.</p>}
    </div>
  );
}

const headings = {
  none: "Pick a song",
  away: "Waiting for the speaker",
  owner: "The music is paused",
  failures: "The music has stopped",
};

function whatResumeDoes({ role, waiting }: RoomView): string {
  if (role !== "owner") return "The owner can start it again.";
  return waiting.length > 0
    ? "Resume starts the next waiting song."
    : "Resume, and whatever is added plays right away.";
}
