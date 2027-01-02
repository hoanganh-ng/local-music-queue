import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";
import { isPanelOpen } from "./panel-words.ts";
import { ResultsPanel } from "./results-panel.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { submitted } from "./submitted.ts";

/** Long enough to see the plus turn into a check. */
const addedShownMs = 900;

type Props = {
  connection: RoomConnection;
  view: RoomView;
  field: preact.RefObject<HTMLInputElement | null>;
  later: Environment["later"];
};

/** The field for words or a link, with the results under it. */
export function AddSong({ connection, view, field, later }: Props) {
  const id = useId();
  const { status, unanswered } = connection.state;
  const isAway = !view.isSpeakerOnline || status === "connecting";
  const { count, limit } = view.ownWaiting;
  const isFull = count >= limit;
  const isOff = isAway || isFull;
  const { area, close } = useClosing(connection, field);
  useClosingWhenAdded(connection, field, later);
  return (
    <div class="field" ref={area}>
      <form
        class="find pill is-edged"
        onSubmit={(event) => {
          const text = submitted(event);
          if (text !== "" && !isOff) connection.ask(text);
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
            placeholder={hintFor(isAway, isFull ? limit : null)}
            // Not `disabled`, which would drop the focus.
            readOnly={isOff}
            aria-disabled={isOff || undefined}
          />
        </div>
        {/* Never `disabled`, which would drop the focus. */}
        <button
          type="submit"
          class="btn main"
          aria-label="Search"
          title="Search"
          aria-disabled={isOff || unanswered.includes("find") || undefined}
        >
          <Icon name="search" />
        </button>
      </form>
      <ResultsPanel connection={connection} view={view} close={close} />
    </div>
  );
}

/** The number is given when the person has no free slot. */
function hintFor(isAway: boolean, limit: number | null): string {
  if (isAway) return "Not available right now";
  return limit === null ? "Search or paste a link" : `You have ${limit} songs waiting`;
}

/** An added song closes the results by itself, unless another one is on its way or was refused. */
function useClosingWhenAdded(
  connection: RoomConnection,
  field: preact.RefObject<HTMLInputElement | null>,
  later: Environment["later"],
) {
  const { lookup, refused, unanswered } = connection.state;
  const isSettled = !unanswered.includes("add-song") && refused?.action !== "add-song";
  const added = lookup?.status === "found" && isSettled ? lookup.added.length : 0;
  useEffect(() => {
    if (added === 0) return;
    const searched = field.current?.value;
    return later(addedShownMs, () => {
      // Only a keyboard's focus goes on to the field. On a phone it would open the keyboard.
      const isKeyboard = document.activeElement?.matches(".results :focus-visible") === true;
      connection.dismiss();
      const input = field.current;
      if (input === null) return;
      // Words typed since then are for the next search.
      if (input.value === searched) input.value = "";
      if (isKeyboard) input.focus();
    });
  }, [connection, lookup?.command, added]);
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
