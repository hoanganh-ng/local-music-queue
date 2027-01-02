import { useId, useLayoutEffect, useRef } from "preact/hooks";

type Props = {
  isOpen: boolean;
  heading: preact.ComponentChildren;
  /** The button that opened it. The focus goes back there. */
  opener: preact.RefObject<HTMLButtonElement | null>;
  close: () => void;
  /** Keeps Escape from closing it, as far as the browser lets a page do that. */
  isHeld?: boolean;
  children: preact.ComponentChildren;
};

/** The browser's own dialog, which holds the focus and closes on Escape. */
export function Modal({ isOpen, heading, opener, close, isHeld, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();

  useLayoutEffect(() => {
    const box = dialog.current;
    if (!isOpen || box === null) return;
    box.showModal();
    return () => {
      box.close();
      opener.current?.focus();
    };
  }, [isOpen, opener]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      onClose={close}
      onCancel={(event) => {
        if (isHeld) event.preventDefault();
      }}
    >
      {isOpen && (
        <>
          <h2 id={title}>{heading}</h2>
          {children}
        </>
      )}
    </dialog>
  );
}
