import type { RoomView, SongView } from "@lmq/core/usecases/room-view.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { ordinal } from "./ordinal.ts";
import { QueueEnd } from "./queue-end.tsx";
import { QueueRow } from "./queue-row.tsx";
import type { RoomConnection, RoomState } from "./room-connection.ts";
import { useKeptFocus } from "./use-kept-focus.ts";
import { useSlide } from "./use-slide.ts";
import { wordsFor } from "./wording.ts";

type Props = {
  connection: RoomConnection;
  view: RoomView;
  /** On a phone. Elsewhere the tabs name the queue and count what waits. */
  hasHeading: boolean;
  /** Whether it is not behind the other tab. */
  isShown: boolean;
  /** Takes the focus where there is no heading and the last row that had it is gone. */
  lastResort: preact.RefObject<HTMLElement | null>;
};

/** The queue as it was when a move was asked for. */
type Asked = { readonly entry: string; readonly order: string };

export function QueueList({ connection, view, hasHeading, isShown, lastResort }: Props) {
  // Before the slide, so that a scroll to the focus is worked out from where rows end up.
  const section = useKeptFocus(lastResort);
  const list = useSlide();
  const asked = useRef<Asked | null>(null);
  const said = useWhileShown(useSaid(connection.state, view, asked), isShown);
  const { status, unanswered } = connection.state;
  const canMove = view.actions.includes("move-song") && view.waiting.length > 1;

  const move = (entry: SongView, toIndex: number) => {
    asked.current = { entry: entry.entry, order: orderOf(view) };
    connection.move(entry.entry, toIndex);
  };

  return (
    <section ref={section}>
      {hasHeading && (
        <div class="head">
          {/* Takes the focus when the last row that had it is gone. */}
          <h2 tabIndex={-1}>Up next</h2>
          <WaitingCount {...view.ownWaiting} />
        </div>
      )}
      {/* Always here, so that what appears in it is heard. */}
      <div role="status">
        {said.refused !== null && <p class="refused">{said.refused}</p>}
        {said.arranged !== null && <p class="spoken">{said.arranged}</p>}
      </div>
      {view.waiting.length > 0 && (
        <ol class="queue" ref={list}>
          {view.waiting.map((entry, at) => (
            // By entry, because the same video can be waiting again later.
            <QueueRow
              key={entry.entry}
              entry={entry}
              arrows={
                canMove && entry.addedBy !== null
                  ? { isFirst: at === 0, isLast: at === view.waiting.length - 1 }
                  : null
              }
              isAway={status === "connecting"}
              isMoving={unanswered.includes("move-song")}
              onMove={(step) => move(entry, at + step)}
              onRemove={() => connection.remove(entry.entry)}
            />
          ))}
        </ol>
      )}
      <QueueEnd connection={connection} view={view} />
    </section>
  );
}

export function WaitingCount({ count, limit }: RoomView["ownWaiting"]) {
  return (
    <span class="count">
      You have {count} of {limit} waiting
    </span>
  );
}

/**
 * News of a queue that cannot be seen is held back, so that it is said when the queue is shown to
 * the person who caused it. It is put in a moment after that, since a screen reader hears only
 * what changes in a place that is already there.
 */
function useWhileShown(said: Said, isShown: boolean): Said {
  const [isHeard, setHeard] = useState(isShown);
  useEffect(() => setHeard(isShown), [isShown]);
  const last = useRef(said);
  if (isShown && isHeard) last.current = said;
  return last.current;
}

function orderOf(view: RoomView): string {
  return view.waiting.map((entry) => entry.entry).join();
}

const queueActions: ReadonlySet<string> = new Set([
  "remove-song",
  "move-song",
  "switch-auto-queue",
]);

/** A refusal is shown. A change that was made can be seen in the queue, so it is only read out. */
type Said = { readonly refused: string | null; readonly arranged: string | null };

/** What the lines under the heading say about the last changes to the queue. */
function useSaid(
  { refused, arranged }: RoomState,
  view: RoomView,
  asked: preact.RefObject<Asked | null>,
): Said {
  // A removed song is no longer in the view, so titles are kept from earlier ones.
  const titles = useRef(new Map<string, string>());
  for (const { entry, song } of view.waiting) titles.current.set(entry, song.title);
  // Said once, so that later changes to the queue are not read out as news.
  const done = useRef<{ of: RoomState["arranged"]; words: string } | null>(null);

  if (arranged !== null && done.current?.of !== arranged) {
    const words = arrangedWords(arranged, view, titles.current, asked.current);
    if (words !== null) done.current = { of: arranged, words };
  }
  const isAboutQueue = refused !== null && queueActions.has(refused.action);
  return {
    refused: isAboutQueue ? wordsFor(refused.reason) : null,
    arranged: arranged !== null && done.current?.of === arranged ? done.current.words : null,
  };
}

/** Null until the view shows the change, because the answer may arrive before the view. */
function arrangedWords(
  { action, entry }: NonNullable<RoomState["arranged"]>,
  view: RoomView,
  titles: ReadonlyMap<string, string>,
  asked: Asked | null,
): string | null {
  const place = view.waiting.findIndex((each) => each.entry === entry) + 1;
  const title = titles.get(entry) ?? "";
  if (action === "remove-song") return place === 0 ? `Removed ${title}.` : null;
  const isOld = asked?.entry === entry && asked.order === orderOf(view);
  // A song that has started meanwhile has no place to name.
  return place === 0 || isOld ? null : `${title}, now ${ordinal(place)} in line.`;
}
