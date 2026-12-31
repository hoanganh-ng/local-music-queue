import { Icon, type IconName } from "./icon.tsx";

type Props = {
  icon: IconName;
  words: string;
  opener?: preact.RefObject<HTMLButtonElement | null>;
  onClick: () => void;
};

/** An icon that opens to show its words under a mouse or with the keyboard's focus. */
export function OpeningButton({ icon, words, opener, onClick }: Props) {
  return (
    <button
      type="button"
      class="btn opening"
      ref={opener ?? null}
      aria-label={words}
      onClick={onClick}
    >
      <Icon name={icon} />
      {/* The name says the words already, so the ones to be seen are not read. */}
      <span class="reveal" aria-hidden="true">
        <span>{words}</span>
      </span>
    </button>
  );
}
