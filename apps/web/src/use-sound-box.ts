import { useCallback, useLayoutEffect, useRef, useState } from "preact/hooks";
import { useDismissal } from "./use-dismissal.ts";

// The style sheet breaks at the same width: from here there is room for the slider beside pause.
const wide = "(min-width: 1181px)";
const isWide = () => window.matchMedia(wide).matches;

/** Whether the focus in the box is one a keyboard put there. */
function isKeyed(box: HTMLElement | null) {
  const active = document.activeElement;
  return box?.contains(active) === true && active?.matches(":focus-visible") === true;
}

type Box = preact.RefObject<HTMLDivElement | null>;

/**
 * Whether the sound is open: one state, for what is seen and what is said. A press opens it.
 * In a wide window so do a mouse over it and the keyboard's focus in it.
 */
export function useSoundBox() {
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const [isOpen, setOpen] = useState(false);
  const pressedBy = useRef("");
  const wantsSlider = useRef(false);
  // In a wide window it stays open around the keyboard's focus, also through Escape.
  const close = useCallback(() => setOpen(isWide() && isKeyed(box.current)), []);
  useDismissal({ isOpen, area: box, opener, close });
  useKeyedWhenWide(box, setOpen);
  const { isHeld, hold, boxProps } = useMouse(box, opener, setOpen);
  useLayoutEffect(() => {
    if (isOpen && wantsSlider.current) slider.current?.focus();
    wantsSlider.current = false;
  }, [isOpen]);

  const buttonProps = {
    onPointerDown: (event: PointerEvent) => {
      pressedBy.current = event.pointerType;
    },
    onClick: (event: MouseEvent) => {
      // Under a mouse or a key a wide window's is open already, and a press goes on to the slider.
      const isGoingOn = isWide() && (event.detail === 0 || pressedBy.current === "mouse");
      const opens = isGoingOn || !isOpen;
      if (opens && isOpen) slider.current?.focus();
      wantsSlider.current = opens && !isOpen;
      setOpen(opens);
    },
  };
  return { box, opener, slider, isOpen, isHeld, boxProps, buttonProps, hold };
}

/** A window made wide around the keyboard's focus shows what that focus opens. */
function useKeyedWhenWide(box: Box, setOpen: (isOpen: boolean) => void) {
  useLayoutEffect(() => {
    const query = window.matchMedia(wide);
    const open = () => {
      if (query.matches && isKeyed(box.current)) setOpen(true);
    };
    query.addEventListener("change", open);
    return () => query.removeEventListener("change", open);
  }, [box, setOpen]);
}

/** What a mouse over it does, and a drag of the slider, which may end anywhere. */
function useMouse(
  box: Box,
  opener: preact.RefObject<HTMLButtonElement | null>,
  setOpen: (isOpen: boolean) => void,
) {
  // While the slider is dragged, also when the mouse has left it.
  const [isHeld, setHeld] = useState(false);
  const mouse = useRef({ isOver: false, isHolding: false });
  // A mouse that has gone closes it, and the focus it left behind goes back to the icon.
  const leave = () => {
    if (!isWide() || isKeyed(box.current)) return;
    setOpen(false);
    if (box.current?.contains(document.activeElement)) opener.current?.focus();
  };
  const hold = (event: PointerEvent) => {
    setHeld(true);
    mouse.current.isHolding = event.pointerType === "mouse";
    const release = () => {
      setHeld(false);
      if (mouse.current.isHolding && !mouse.current.isOver) leave();
      mouse.current.isHolding = false;
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
  };
  const boxProps = {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      mouse.current.isOver = true;
      if (isWide()) setOpen(true);
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      mouse.current.isOver = false;
      if (!mouse.current.isHolding) leave();
    },
    onfocusin: () => {
      if (isWide() && isKeyed(box.current)) setOpen(true);
    },
  };
  return { isHeld, hold, boxProps };
}
