import { useId } from "preact/hooks";
import { Icon } from "./icon.tsx";
import { submitted } from "./submitted.ts";

type Props = {
  label: string;
  hint: string;
  action: string;
  isBusy: boolean;
  error: string | null;
  value: string;
  /** For a pale panel, where the field needs an edge to be seen. */
  isEdged?: boolean;
  send: (code: string) => void;
};

/** A code in one field with its button, and why it was refused underneath. */
export function CodeForm(props: Props) {
  const { label, hint, action, isBusy, error, value, isEdged, send } = props;
  const field = useId();
  const reason = `${field}-error`;
  const pill = ["pill", isEdged && "is-edged", error !== null && "is-wrong"]
    .filter(Boolean)
    .join(" ");
  return (
    <form
      class="codes"
      onSubmit={(event) => {
        const code = submitted(event);
        if (code !== "" && !isBusy) send(code);
      }}
    >
      <label for={field}>{label}</label>
      <div class={pill}>
        {/* Only the starting text, so that drawing again never undoes what is being typed. */}
        <input
          key={value}
          id={field}
          defaultValue={value}
          placeholder={hint}
          autocomplete="off"
          autocapitalize="characters"
          spellcheck={false}
          required
          aria-invalid={error === null ? undefined : true}
          aria-describedby={error === null ? undefined : reason}
        />
        {/* Not `disabled` while busy, which would drop the focus. */}
        <button type="submit" class="btn main" aria-disabled={isBusy || undefined}>
          {action}
        </button>
      </div>
      {error !== null && (
        <p class="error" id={reason} role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
    </form>
  );
}
