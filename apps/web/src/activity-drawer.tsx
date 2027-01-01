import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useId, useLayoutEffect, useRef } from "preact/hooks";
import { Chat } from "./chat.tsx";
import { Icon } from "./icon.tsx";
import { isPanelOpen } from "./panel-words.ts";
import type { RoomConnection } from "./room-connection.ts";
import { useActivityNews } from "./use-activity-news.ts";
import { useDrawer } from "./use-drawer.ts";

type Props = { connection: RoomConnection; view: RoomView };

/** A phone's activity: a tab on the right edge, and the drawer it brings out. */
export function ActivityDrawer({ connection, view }: Props) {
  const isAway = view.vote !== null || isPanelOpen(connection.state);
  const drawer = useDrawer(isAway);
  // Seen once it is open, not while it is only pulled into view.
  const hasNews = useActivityNews(connection, drawer.isShown && !drawer.isPreview);
  const name = hasNews ? "Activity, something new" : "Activity";
  const beside = useTapBeside(drawer.slideShut);
  const title = useId();
  const shut = useRef<HTMLButtonElement>(null);
  // A shut drawer holds nothing, so the focus is put on Close once that is there.
  useLayoutEffect(() => {
    if (drawer.isShown) shut.current?.focus({ preventScroll: true });
  }, [drawer.isShown]);

  return (
    <>
      <button
        ref={drawer.tab}
        type="button"
        class="pull"
        hidden={isAway}
        aria-label={name}
        title={name}
        aria-haspopup="dialog"
        onPointerDown={drawer.onPointerDown}
        onClick={drawer.openByTap}
      >
        <Icon name="chat" />
        {hasNews && <span class="new" aria-hidden="true" />}
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the tap beside is Escape for a keyboard, which the dialog hears as cancel */}
      <dialog
        ref={drawer.box}
        class="drawer"
        aria-labelledby={title}
        // A press beside it is a tap there or nothing: a swipe from the edge is the phone's.
        onPointerDown={(event) => drawer.onPointerDown(event, !beside.onPointerDown(event))}
        onClick={beside.onClick}
        onCancel={(event) => {
          event.preventDefault();
          drawer.slideShut();
        }}
        onClose={drawer.closed}
        // Or the browser would drag a picture away instead of the drawer.
        onDragStart={(event) => event.preventDefault()}
      >
        {drawer.isShown && (
          <>
            <header>
              <Icon name="chat" />
              <h2 id={title}>Activity</h2>
              <button
                ref={shut}
                type="button"
                class="btn plain round"
                aria-label="Close"
                title="Close"
                onClick={drawer.slideShut}
              >
                <Icon name="close" />
              </button>
            </header>
            <Chat connection={connection} isFromNewest isPreview={drawer.isPreview} />
          </>
        )}
      </dialog>
    </>
  );
}

/** A tap beside the drawer lands on the dialog itself, left of what can be seen of it. */
function useTapBeside(shut: () => void) {
  const beganBeside = useRef(false);
  const isBeside = (event: MouseEvent & { currentTarget: HTMLElement }) =>
    event.target === event.currentTarget &&
    event.clientX <= event.currentTarget.getBoundingClientRect().left;
  return {
    /** Says whether the press began beside the drawer. */
    onPointerDown: (event: PointerEvent & { currentTarget: HTMLElement }) => {
      beganBeside.current = isBeside(event);
      return beganBeside.current;
    },
    onClick: (event: MouseEvent & { currentTarget: HTMLElement }) => {
      // A press that began inside and was let go beside it is no tap there.
      const began = beganBeside.current || event.detail === 0;
      beganBeside.current = false;
      if (began && isBeside(event)) shut();
    },
  };
}
