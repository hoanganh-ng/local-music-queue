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
  const hasNews = useActivityNews(connection, drawer.isSeen);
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
        aria-label={hasNews ? "Activity, something new" : "Activity"}
        aria-haspopup="dialog"
        onPointerDown={drawer.onPointerDown}
        onClick={drawer.openByTap}
      >
        <span class="pull-tab">
          <Icon name="chat" />
          {hasNews && <span class="new" aria-hidden="true" />}
        </span>
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the tap beside is Escape for a keyboard, which the dialog hears as cancel */}
      <dialog
        ref={drawer.box}
        class="drawer"
        aria-labelledby={title}
        onPointerDown={(event) => {
          beside.onPointerDown(event);
          drawer.onPointerDown(event);
        }}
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
            <Chat connection={connection} isFromNewest />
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
    onPointerDown: (event: PointerEvent & { currentTarget: HTMLElement }) => {
      beganBeside.current = isBeside(event);
    },
    onClick: (event: MouseEvent & { currentTarget: HTMLElement }) => {
      // A press that began inside and was let go beside it is no tap there.
      const began = beganBeside.current || event.detail === 0;
      beganBeside.current = false;
      if (began && isBeside(event)) shut();
    },
  };
}
