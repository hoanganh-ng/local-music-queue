import { Icon, type IconName } from "./icon.tsx";
import { SkipNote } from "./skip-note.tsx";

type Props = {
  icon: IconName | "skip-note";
  words: string;
  opener?: preact.RefObject<HTMLButtonElement | null>;
  isOff?: boolean;
  /** The ID of a line that says more about the button, such as why it is off. */
  describedBy?: string | undefined;
  onClick: (event: MouseEvent) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
};

/** An icon that opens to show its words under a mouse or with the keyboard's focus. */
export function OpeningButton(props: Props) {
  const { icon, words, opener, isOff, describedBy, onClick, onKeyDown } = props;
  return (
    <button
      type="button"
      class="btn opening"
      ref={opener ?? null}
      aria-label={words}
      aria-describedby={describedBy}
      // Never `disabled`, which would drop the focus.
      aria-disabled={isOff || undefined}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {icon === "skip-note" ? <SkipNote /> : <Icon name={icon} />}
      {/* The name says the words already, so the ones to be seen are not read. */}
      <span class="reveal" aria-hidden="true">
        <span>{words}</span>
      </span>
    </button>
  );
}
