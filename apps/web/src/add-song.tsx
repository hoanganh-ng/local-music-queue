import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useId, useLayoutEffect, useRef } from "preact/hooks";
import { Icon } from "./icon.tsx";
import { isPanelOpen } from "./panel-words.ts";
import { ResultsPanel } from "./results-panel.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { submitted } from "./submitted.ts";

type Props = {
  connection: RoomConnection;
  view: RoomView;
  field: preact.RefObject<HTMLInputElement | null>;
};

/** The field for words or a link, with the results under it. */
export function AddSong({ connection, view, field }: Props) {
  const id = useId();
  const { status, unanswered } = connection.state;
  const isAway = !view.isSpeakerOnline || status === "connecting";
  const { area, close } = useClosing(connection, field);
  return (
    <div class="field" ref={area}>
      <form
        class="find pill is-edged"
        onSubmit={(event) => {
          const text = submitted(event);
          if (text !== "" && !isAway) connection.ask(text);
        }}
      >
        <div>
          <label for={id}>Add a song</label>
          <input
            id={id}
            ref={field}
            type="text"
            enterkeyhint="search"
            autocomplete="off"
            placeholder={isAway ? "Not available right now" : "Search or paste a link"}
            // Not `disabled`, which would drop the focus.
            readOnly={isAway}
            aria-disabled={isAway || undefined}
          />
        </div>
        {/* Never `disabled`, which would drop the focus. */}
        <button
          type="submit"
          class="btn main"
          aria-label="Search"
          title="Search"
          aria-disabled={isAway || unanswered.includes("find") || undefined}
        >
          <Icon name="search" />
        </button>
      </form>
      <ResultsPanel connection={connection} view={view} close={close} />
    </div>
  );
}

/** Close, Escape and a press outside put the results away and empty the field. */
function useClosing(connection: RoomConnection, field: preact.RefObject<HTMLInputElement | null>) {
  const area = useRef<HTMLDivElement>(null);
  const isOpen = isPanelOpen(connection.state);
  const close = (isFocusWanted: boolean) => {
    connection.dismiss();
    if (field.current !== null) field.current.value = "";
    if (isFocusWanted) field.current?.focus();
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    // A drag that selects the text may end outside, and its click then lands there.
    let beganInside = false;
    // The path as it was when pressed: what was pressed may be gone by now.
    const isInside = (event: Event) =>
      event
        .composedPath()
        .some(
          (each) =>
            each === area.current ||
            each instanceof HTMLDialogElement ||
            (each instanceof HTMLElement && each.hasAttribute("data-keeps-results")),
        );
    const onPointer = (event: Event) => {
      beganInside = isInside(event);
    };
    const onClick = (event: Event) => {
      if (!isInside(event) && !beganInside) close(false);
      beganInside = false;
    };
    const onKey = (event: KeyboardEvent) => {
      // A click made by a key has no pointer press of its own.
      beganInside = false;
      // In a dialog, Escape is the dialog's.
      if (event.key === "Escape" && document.querySelector("dialog[open]") === null) close(true);
    };
    // On the way down, so that the results are gone before the pressed control acts.
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen, connection]);

  return { area, close };
}
