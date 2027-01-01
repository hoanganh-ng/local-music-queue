import { useLayoutEffect } from "preact/hooks";

type Opened = {
  isOpen: boolean;
  /** What has opened, with the button that opened it. */
  area: preact.RefObject<HTMLElement | null>;
  opener: preact.RefObject<HTMLElement | null>;
  close: () => void;
};

/** Escape, a press outside and the focus moving on close what has opened. */
export function useDismissal({ isOpen, area, opener, close }: Opened) {
  useLayoutEffect(() => {
    const box = area.current;
    if (!isOpen || box === null) return;
    // A drag that begins inside may end outside.
    let beganInside = false;
    let heldFocus = false;
    const isInside = (event: Event) => event.composedPath().includes(box);
    const dismiss = (hadFocus: boolean) => {
      close();
      const now = document.activeElement;
      // A press on another control has taken the focus there, where it stays.
      if (hadFocus && (now === null || now === document.body || box.contains(now))) {
        opener.current?.focus();
      }
    };
    const onDown = (event: Event) => {
      beganInside = isInside(event);
      heldFocus = box.contains(document.activeElement);
    };
    // Both: an iPhone may send no click for a press on plain page, and a key sends no pointer.
    const onUp = (event: Event) => {
      if (!isInside(event) && !beganInside) dismiss(heldFocus);
    };
    const onClick = (event: Event) => {
      if (!isInside(event) && !beganInside) {
        dismiss(heldFocus || box.contains(document.activeElement));
      }
      beganInside = false;
      heldFocus = false;
    };
    const onKey = (event: KeyboardEvent) => {
      // In a dialog, Escape is the dialog's.
      if (event.key === "Escape" && document.querySelector("dialog[open]") === null) {
        dismiss(box.contains(document.activeElement));
      }
    };
    // What has the focus is never left hidden behind, or hiding what comes next.
    const onLeave = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && !box.contains(event.relatedTarget)) close();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey);
    box.addEventListener("focusout", onLeave);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey);
      box.removeEventListener("focusout", onLeave);
    };
  }, [isOpen, area, opener, close]);
}
