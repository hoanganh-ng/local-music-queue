import type { RoomView, SongView } from "@lmq/core/usecases/room-view.ts";
import { useRef } from "preact/hooks";
import { QueueEnd } from "./queue-end.tsx";
import { QueueRow } from "./queue-row.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { useKeptFocus } from "./use-kept-focus.ts";
import { type Asked, orderOf, useQueueNews } from "./use-queue-news.ts";
import { useSlide } from "./use-slide.ts";

type Props = {
  connection: RoomConnection;
  view: RoomView;
  /** On a phone. Elsewhere the tabs name the queue and count what waits. */
  hasHeading: boolean;
  /** Whether nothing hides it: the other tab, the results or a dialog. */
  isShown: boolean;
  /** Takes the focus where there is no heading and the last row that had it is gone. */
  lastResort: preact.RefObject<HTMLElement | null>;
};

export function QueueList({ connection, view, hasHeading, isShown, lastResort }: Props) {
  // Before the slide, so that a scroll to the focus is worked out from where rows end up.
  const section = useKeptFocus(lastResort);
  const list = useSlide();
  const asked = useRef<Asked | null>(null);
  const said = useQueueNews(connection.state, view, asked, isShown);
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
