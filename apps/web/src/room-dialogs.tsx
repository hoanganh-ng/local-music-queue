import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { createContext } from "preact";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { EndRoom } from "./end-room.tsx";
import type { Environment } from "./environment.ts";
import { Invite } from "./invite.tsx";
import { RenameRoom } from "./rename-room.tsx";
import type { RoomConnection } from "./room-connection.ts";

/** "peek" is the drawer pulled into view and not yet open: nothing in it counts as read. */
export type Dialog = "invite" | "end" | "name" | "activity" | "peek";

/** Opens a dialog of the room. The focus goes back to `from` when it closes. */
export const DialogOpener = createContext<(dialog: Dialog, from: HTMLElement | null) => void>(
  () => {},
);

/** For a dialog that stands among what RoomDialogs holds: which is open, and how to close. */
export const ShownDialog = createContext<{ shown: Dialog | null; close: () => void }>({
  shown: null,
  close: () => {},
});

/** Whether any of the drawer shows. */
export const isDrawer = (dialog: Dialog | null) => dialog === "activity" || dialog === "peek";

/**
 * Which dialog of the room is open. This is the one place that says so: while one is, the page
 * behind it can be neither used nor heard. A new modal dialog opens through here too.
 */
export function useOpenDialog(view: RoomView, isNarrow: boolean) {
  const [asked, show] = useState<Dialog | null>(null);
  // Only the one who may end the room or name its speaker has those dialogs, and only a phone has
  // the drawer.
  const isGone =
    (asked === "end" && !view.actions.includes("end-room")) ||
    (asked === "name" && view.speaker == null) ||
    (isDrawer(asked) && !isNarrow);
  // Forgotten, so that nothing opens by itself when the window narrows again.
  useLayoutEffect(() => {
    if (!isNarrow) show((each) => (isDrawer(each) ? null : each));
  }, [isNarrow]);
  return { shown: isGone ? null : asked, show };
}

export type BarProps = {
  connection: RoomConnection;
  view: RoomView;
};

/**
 * The dialogs stand apart from the dock and the header, which give way to each other when the
 * window's width changes. An open dialog stays.
 */
export function RoomDialogs({
  connection,
  view,
  environment,
  dialog: { shown, show },
  children,
}: BarProps & {
  environment: Environment;
  dialog: ReturnType<typeof useOpenDialog>;
  children: preact.ComponentChildren;
}) {
  const { open, opener } = useOpener(show);
  const close = useCallback(() => show(null), [show]);
  const current = useMemo(() => ({ shown, close }), [shown, close]);
  return (
    <>
      <DialogOpener.Provider value={open}>
        <ShownDialog.Provider value={current}>{children}</ShownDialog.Provider>
      </DialogOpener.Provider>
      <Invite
        code={view.code}
        name={view.name ?? null}
        copy={environment.copy}
        isOpen={shown === "invite"}
        opener={opener}
        close={close}
      />
      {view.speaker != null && (
        <RenameRoom
          speaker={view.speaker}
          name={view.name ?? null}
          fetch={environment.fetch}
          isOpen={shown === "name"}
          opener={opener}
          close={close}
        />
      )}
      {view.actions.includes("end-room") && (
        <EndRoom
          connection={connection}
          turn={view.turn}
          isOpen={shown === "end"}
          opener={opener}
          close={close}
        />
      )}
    </>
  );
}

function useOpener(show: (dialog: Dialog) => void) {
  const from = useRef<HTMLElement | null>(null);
  const asked = useRef<Dialog>("invite");
  const open = useCallback(
    (dialog: Dialog, button: HTMLElement | null) => {
      from.current = button;
      asked.current = dialog;
      show(dialog);
    },
    [show],
  );
  const opener = useMemo(
    () => ({
      get current() {
        if (from.current?.isConnected) return from.current as HTMLButtonElement;
        // It went with the dock or the header: the one that does the same takes its place.
        const mark = `[data-opens~="${asked.current}"]`;
        const same = `.frame ${mark}, .room-name ${mark}`;
        return document.querySelector<HTMLButtonElement>(same);
      },
    }),
    [],
  );
  return { open, opener };
}
