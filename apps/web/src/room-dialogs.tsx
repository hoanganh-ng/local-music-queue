import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { createContext } from "preact";
import { useCallback, useMemo, useRef, useState } from "preact/hooks";
import { EndRoom } from "./end-room.tsx";
import type { Environment } from "./environment.ts";
import { Invite } from "./invite.tsx";
import type { RoomConnection } from "./room-connection.ts";

export type Dialog = "invite" | "end";

/** Opens a dialog of the room. The focus goes back to `from` when it closes. */
export const DialogOpener = createContext<(dialog: Dialog, from: HTMLElement | null) => void>(
  () => {},
);

/**
 * Which dialog of the room is open. This is the one place that says so: while one is, the page
 * behind it can be neither used nor heard. A new modal dialog opens through here too.
 */
export function useOpenDialog(view: RoomView) {
  const [asked, show] = useState<Dialog | null>(null);
  // Only the one who may end the room has that dialog.
  const shown = asked === "end" && !view.actions.includes("end-room") ? null : asked;
  return { shown, show };
}

export type BarProps = {
  connection: RoomConnection;
  view: RoomView;
  copy: Environment["copy"];
};

/**
 * The dialogs stand apart from the dock and the header, which give way to each other when the
 * window's width changes. An open dialog stays.
 */
export function RoomDialogs({
  connection,
  view,
  copy,
  dialog: { shown, show },
  children,
}: BarProps & {
  dialog: ReturnType<typeof useOpenDialog>;
  children: preact.ComponentChildren;
}) {
  const { open, opener } = useOpener(show);
  const close = useCallback(() => show(null), [show]);
  return (
    <>
      <DialogOpener.Provider value={open}>{children}</DialogOpener.Provider>
      <Invite
        code={view.code}
        copy={copy}
        isOpen={shown === "invite"}
        opener={opener}
        close={close}
      />
      {view.actions.includes("end-room") && (
        <EndRoom connection={connection} isOpen={shown === "end"} opener={opener} close={close} />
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
        const same = `.frame [data-opens~="${asked.current}"]`;
        return document.querySelector<HTMLButtonElement>(same);
      },
    }),
    [],
  );
  return { open, opener };
}
