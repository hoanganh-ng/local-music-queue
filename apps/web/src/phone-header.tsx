import { useCallback, useContext, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./icon.tsx";
import { Logo } from "./logo.tsx";
import { type BarProps, type Dialog, DialogOpener } from "./room-dialogs.tsx";
import { useDismissal } from "./use-dismissal.ts";

/** The way Home, the room's code and the menu, above a narrow page. */
export function PhoneHeader({ view }: BarProps) {
  return (
    <header class="phone">
      <Logo isLink />
      <span class="code">
        <span class="spoken">Room </span>
        {view.code}
      </span>
      <Menu canEnd={view.actions.includes("end-room")} />
    </header>
  );
}

/** A plain list of buttons under three dots. */
function Menu({ canEnd }: { canEnd: boolean }) {
  const open = useContext(DialogOpener);
  const [isOpen, setOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const dots = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismissal({ isOpen, area, opener: dots, close });
  useLayoutEffect(() => {
    if (isOpen) list.current?.querySelector("button")?.focus();
  }, [isOpen]);

  const choose = (dialog: Dialog) => {
    setOpen(false);
    // The dialog gives the focus back to the dots, because the choice is gone by then.
    open(dialog, dots.current);
  };

  return (
    <div class="more" ref={area}>
      <button
        type="button"
        class="btn plain round"
        aria-label="More"
        title="More"
        aria-expanded={isOpen}
        data-opens="invite end"
        ref={dots}
        onClick={() => setOpen(!isOpen)}
      >
        <Icon name="dots" />
      </button>
      {isOpen && (
        <div class="menu" ref={list}>
          <button
            type="button"
            class="btn plain"
            data-opens="invite"
            onClick={() => choose("invite")}
          >
            <Icon name="invite" />
            Invite people
          </button>
          {canEnd && (
            <button type="button" class="btn plain" data-opens="end" onClick={() => choose("end")}>
              <Icon name="end" />
              End room
            </button>
          )}
        </div>
      )}
    </div>
  );
}
