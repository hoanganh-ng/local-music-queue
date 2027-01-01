import { useCallback, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { useDismissal } from "./use-dismissal.ts";

// A held arrow key makes a change at every step, and the room needs only the last one.
const restMs = 300;

type Props = {
  connection: RoomConnection;
  volume: number; // the room's
  isAway: boolean;
  later: Environment["later"];
};

export function Volume({ connection, volume, isAway, later }: Props) {
  const { shown, isMoving, move, choose, letGo } = useOwnValue(connection, volume, later);
  const { box, opener, slider, isOpen, toggle, isHeld, hold } = useSoundBox();
  // A move that began before the connection was lost is still the person's wish.
  const isRefused = () => isAway && !isMoving();
  return (
    <div class="sound">
      <div class={`sound-box${isOpen ? " is-open" : ""}${isHeld ? " is-held" : ""}`} ref={box}>
        <button
          type="button"
          class="btn speaker"
          aria-label="Volume"
          title="Volume"
          aria-expanded={isOpen}
          ref={opener}
          onClick={toggle}
        >
          <Icon name="sound" />
        </button>
        <input
          ref={slider}
          onPointerDown={hold}
          type="range"
          min="0"
          max="100"
          aria-label="Volume"
          // Never `disabled`, which would drop the focus.
          aria-disabled={isAway || undefined}
          value={shown}
          style={{ "--at": `${shown}%` }}
          onInput={(e) => {
            // A range cannot be made read-only, so a move is put back.
            if (isRefused()) e.currentTarget.value = String(shown);
            else move(e.currentTarget.valueAsNumber);
          }}
          onChange={(e) => {
            if (!isRefused()) choose(e.currentTarget.valueAsNumber);
          }}
          onPointerUp={(e) => letGo(e.currentTarget.valueAsNumber)}
          onPointerCancel={(e) => letGo(e.currentTarget.valueAsNumber)}
        />
      </div>
    </div>
  );
}

/**
 * Where there is no room for the slider beside pause, and on a touch screen, a press opens it.
 * Under a mouse or with the keyboard's focus a wide window's style sheet does.
 */
function useSoundBox() {
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const [isOpen, setOpen] = useState(false);
  // While the slider is dragged, also when the mouse has left it.
  const [isHeld, setHeld] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useDismissal({ isOpen, area: box, opener, close });
  useLayoutEffect(() => {
    if (isOpen) slider.current?.focus();
  }, [isOpen]);
  const hold = () => {
    setHeld(true);
    const release = () => {
      setHeld(false);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
  };
  const toggle = () => setOpen(!isOpen);
  return { box, opener, slider, isOpen, toggle, isHeld, hold };
}

/** The person's own value, from the first move until the room has answered it. */
function useOwnValue(connection: RoomConnection, volume: number, later: Environment["later"]) {
  const [own, setOwn] = useState<number | null>(null);
  const [, setSent] = useState(0);
  const movedFrom = useRef<number | null>(null); // while a move is not let go
  const cancel = useRef<(() => void) | null>(null); // while a value waits to be sent
  const isBusy = movedFrom.current !== null || cancel.current !== null;
  if (own !== null && !isBusy && !connection.state.unanswered.includes("set-volume")) {
    setOwn(null);
  }
  const shown = own ?? volume;

  const isMoving = () => movedFrom.current !== null;
  const move = (value: number) => {
    movedFrom.current ??= shown;
    setOwn(value);
  };
  const choose = (value: number) => {
    movedFrom.current = null;
    setOwn(value);
    cancel.current?.();
    // Not cancelled when the slider goes, as when the song ends: the wish still holds.
    cancel.current = later(restMs, () => {
      cancel.current = null;
      connection.setVolume(value);
      setSent((count) => count + 1);
    });
  };
  // A move that ends where it began makes no change event.
  const letGo = (value: number) => {
    if (value !== movedFrom.current) return;
    movedFrom.current = null;
    setSent((count) => count + 1);
  };
  return { shown, isMoving, move, choose, letGo };
}
