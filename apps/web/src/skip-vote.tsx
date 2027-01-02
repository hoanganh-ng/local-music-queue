import type { VOTE_LENGTH_MS } from "@lmq/core/domain/limits.ts";
import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useId, useLayoutEffect, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";
import { onePress } from "./one-press.ts";
import { OpeningButton } from "./opening-button.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { useEverySecond } from "./use-every-second.ts";
import { wordsFor } from "./wording.ts";

// The page may only import types from core. This type makes any other number than the room's an error.
const voteLengthMs: typeof VOTE_LENGTH_MS = 30_000;

type Choice = "skip" | "keep";
type Vote = NonNullable<RoomView["vote"]>;
type Props = { connection: RoomConnection; view: RoomView; environment: Environment };

/** The running vote, wherever the window's width has it stand. */
export function RunningVote({ connection, view, environment }: Props) {
  const { current, vote, actions } = view;
  if (current === null || vote === null) return null;
  return (
    <VoteCard
      connection={connection}
      play={current.play}
      vote={vote}
      canVote={actions.includes("vote")}
      environment={environment}
    />
  );
}

/**
 * How a vote can be started, and on a laptop the running one too. Whether it can is the room's
 * to say. A phone has the running one above its field.
 */
export function SkipVote(props: Props & { isVoteApart: boolean }) {
  const { connection, view, isVoteApart } = props;
  const { current, vote, voteBlocked, actions } = view;
  if (current === null) return null;
  if (vote !== null) return isVoteApart ? null : <RunningVote {...props} />;
  const isTooFew = voteBlocked === "too-few-guests";
  if (!isTooFew && (!actions.includes("vote") || voteBlocked !== null || view.kept !== null)) {
    return null;
  }
  return (
    <VoteOffer key={current.play} connection={connection} play={current.play} isTooFew={isTooFew} />
  );
}

type Offer = { connection: RoomConnection; play: string; isTooFew: boolean };

/** With too few guests it is off, and only someone who reaches for it reads why. */
function VoteOffer({ connection, play, isTooFew }: Offer) {
  const noteId = useId();
  // A touch screen has no mouse over the button to show the note, so a press does, until the next
  // press anywhere or until the focus moves on.
  const [isAsked, setAsked] = useState(false);
  useLayoutEffect(() => {
    if (!isAsked) return;
    const forget = () => setAsked(false);
    const events = ["pointerdown", "focusout"] as const;
    for (const each of events) document.addEventListener(each, forget);
    return () => {
      for (const each of events) document.removeEventListener(each, forget);
    };
  }, [isAsked]);
  const isAway = connection.state.status === "connecting";
  const press = onePress(() => {
    if (isTooFew) setAsked(true);
    else if (!isAway) connection.openVote(play);
  });
  return (
    <>
      <div class="controls is-only">
        <OpeningButton
          icon="skip-note"
          words="Vote to skip"
          isOff={isAway || isTooFew}
          describedBy={isTooFew ? noteId : undefined}
          {...press}
        />
      </div>
      {isTooFew && (
        <p id={noteId} class={isAsked ? "few is-asked" : "few"}>
          {wordsFor("too-few-guests")}
        </p>
      )}
    </>
  );
}

type Card = {
  connection: RoomConnection;
  play: string;
  vote: Vote;
  canVote: boolean;
  environment: Environment;
};

function VoteCard({ connection, play, vote, canVote, environment }: Card) {
  const { status, cloudAheadMs } = connection.state;
  const leftMs = Math.max(0, vote.closesAt - environment.now() - cloudAheadMs);
  // At 0 the page only waits: the room alone ends a vote.
  useEverySecond(environment, leftMs > 0);
  const seconds = Math.ceil(Math.min(leftMs, voteLengthMs) / 1000);
  const isAway = status === "connecting";
  const cast = (choice: Choice) => {
    // An unanswered ballot may still change the choice the room has told of. Asked at the press,
    // because the page may not have been drawn again since the last one.
    const isMade = choice === vote.mine && !connection.state.unanswered.includes("cast-vote");
    if (!isAway && !isMade) connection.castVote(play, choice);
  };
  const block = (choice: Choice) => (
    <Block
      choice={choice}
      count={vote.totals[choice]}
      isMine={vote.mine === choice}
      isOff={isAway}
      cast={canVote ? () => cast(choice) : null}
    />
  );
  return (
    <div class="vote">
      <header>
        <h2>{voteHeading(canVote)}</h2>
        <time>{seconds} s</time>
      </header>
      <div class="left" aria-hidden="true">
        <i style={{ transform: `scaleX(${seconds / (voteLengthMs / 1000)})` }} />
      </div>
      <div class="sides">
        {block("skip")}
        {block("keep")}
      </div>
      <p>Skips with {vote.skipsNeeded} votes and a lead.</p>
    </div>
  );
}

export function voteHeading(canVote: boolean): string {
  return canVote ? "Skip this song?" : "Guests are voting";
}

type BlockProps = {
  choice: Choice;
  count: number;
  isMine: boolean;
  isOff: boolean;
  /** Null for someone who only looks on. */
  cast: (() => void) | null;
};

const names = { skip: "Skip", keep: "Keep" } as const;

/** One side of the vote. It grows with its votes. */
function Block({ choice, count, isMine, isOff, cast }: BlockProps) {
  const name = names[choice];
  const shared = {
    class: `side is-${choice}`,
    "aria-label": `${name}, ${count} ${count === 1 ? "vote" : "votes"}`,
    style: { flexGrow: count + 1 },
  };
  const inside = (
    <>
      <span>
        {name}
        {isMine && (
          <span class="mine">
            <Icon name="done" />
          </span>
        )}
      </span>
      <b>{count}</b>
    </>
  );
  if (cast === null) {
    return (
      <div role="img" {...shared}>
        {inside}
      </div>
    );
  }
  return (
    <button
      type="button"
      {...shared}
      aria-pressed={isMine}
      aria-disabled={isOff || undefined}
      // A press here is a ballot, not a press outside the results.
      data-keeps-results
      {...onePress(cast)}
    >
      {inside}
    </button>
  );
}

/** How the vote ended, if it kept the song. It is read out from `VoteNews`, so not here. */
export function KeptLine({ kept }: { kept: RoomView["kept"] }) {
  if (kept === null) return null;
  return (
    <p class="kept" aria-hidden="true">
      Kept: {kept.keep} keep, {kept.skip} skip
    </p>
  );
}

/** Said once each: these words change only when a vote starts or ends. */
export function VoteNews({ view }: { view: RoomView }) {
  const { vote, kept } = view;
  let news: string | null = null;
  if (vote !== null) news = voteHeading(view.actions.includes("vote"));
  else if (kept !== null) {
    news = `The room kept this song: ${kept.skip} skip, ${kept.keep} keep.`;
  }
  // Always here, so that what appears in it is heard.
  return <div role="status">{news !== null && <p class="spoken">{news}</p>}</div>;
}
