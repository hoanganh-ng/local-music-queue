import { useId, useLayoutEffect, useRef } from "preact/hooks";

type Props = {
  isOpen: boolean;
  heading: string;
  /** The button that opened it. The focus goes back there. */
  opener: preact.RefObject<HTMLButtonElement | null>;
  close: () => void;
  children: preact.ComponentChildren;
};

/** The browser's own dialog, which holds the focus and closes on Escape. */
export function Modal({ isOpen, heading, opener, close, children }: Props) {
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
    <dialog ref={dialog} aria-labelledby={title} onClose={close}>
      {isOpen && (
        <>
          <h2 id={title}>{heading}</h2>
          {children}
        </>
      )}
    </dialog>
  );
}
