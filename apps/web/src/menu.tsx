import { useCallback, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon, type IconName } from "./icon.tsx";
import { useDismissal } from "./use-dismissal.ts";

export type Choice = {
  readonly icon: IconName;
  readonly words: string;
  readonly opens?: string; // the dialog, for the focus to find its way back
  /** Handed the three dots, which a dialog gives the focus back to: the choice is gone by then. */
  readonly choose: (dots: HTMLButtonElement | null) => void;
};

type Props = {
  label: string;
  choices: readonly Choice[];
  opens?: string;
  /** Marks the three dots, so that they can be found again. */
  mark?: string;
};

/** A plain list of buttons under three dots. */
export function Menu({ label, choices, opens, mark }: Props) {
  const [isOpen, setOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const dots = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismissal({ isOpen, area, opener: dots, close });
  useLayoutEffect(() => {
    if (isOpen) list.current?.querySelector("button")?.focus();
  }, [isOpen]);

  return (
    <div class="more" ref={area}>
      <button
        type="button"
        class="btn plain round"
        aria-label={label}
        title="More"
        aria-expanded={isOpen}
        data-opens={opens}
        data-dots={mark}
        ref={dots}
        onClick={() => setOpen(!isOpen)}
      >
        <Icon name="dots" />
      </button>
      {isOpen && (
        <div class="menu" ref={list}>
          {choices.map((each) => (
            <button
              key={each.words}
              type="button"
              class="btn plain"
              data-opens={each.opens}
              onClick={() => {
                setOpen(false);
                each.choose(dots.current);
              }}
            >
              <Icon name={each.icon} />
              {each.words}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
