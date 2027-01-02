import { useId } from "preact/hooks";
import { Modal } from "./modal.tsx";
import { submitted } from "./submitted.ts";

type Props = {
  isOpen: boolean;
  name: string; // what the field starts with
  /** The words of the way out without saving. */
  leave: string;
  isBusy: boolean;
  error: string | null;
  opener: preact.RefObject<HTMLButtonElement | null>;
  save: (name: string) => void;
  close: () => void;
};

/** Asks where a speaker stands. It is closed by the caller, once the name has been taken. */
export function NameWindow(props: Props) {
  const { isOpen, opener, close, isBusy } = props;
  return (
    <Modal
      isOpen={isOpen}
      heading="Name this speaker"
      opener={opener}
      close={close}
      isHeld={isBusy}
    >
      <p>Everyone in its room sees the name.</p>
      <NameForm {...props} />
    </Modal>
  );
}

function NameForm({ name, leave, isBusy, error, save, close }: Props) {
  const field = useId();
  const reason = `${field}-error`;
  return (
    <form
      onSubmit={(event) => {
        const typed = submitted(event);
        if (!isBusy) save(typed);
      }}
    >
      <label for={field}>Where does it stand?</label>
      {/* No `maxlength`, which would cut an emoji apart. The cloud counts. */}
      <input
        id={field}
        class="name-field"
        defaultValue={name}
        placeholder="Living room"
        autocomplete="off"
        dir="auto"
        aria-invalid={error === null ? undefined : true}
        aria-describedby={error === null ? undefined : reason}
        // The dialog gives it the focus as it opens, which is when the old name is selected.
        onFocus={(event) => event.currentTarget.select()}
      />
      {error !== null && (
        <p class="refused" id={reason} role="alert">
          {error}
        </p>
      )}
      <div class="choices">
        <button
          type="button"
          class="btn"
          aria-disabled={isBusy || undefined}
          onClick={() => {
            if (!isBusy) close();
          }}
        >
          {leave}
        </button>
        <button type="submit" class="btn main" aria-disabled={isBusy || undefined}>
          Save
        </button>
      </div>
    </form>
  );
}
