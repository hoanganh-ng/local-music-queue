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
  send: (code: string) => void;
};

/** A code in one field with its button, and why it was refused underneath. */
export function CodeForm({ label, hint, action, isBusy, error, value, send }: Props) {
  const field = useId();
  const reason = `${field}-error`;
  return (
    <form
      class="codes"
      onSubmit={(event) => {
        const code = submitted(event);
        if (code !== "" && !isBusy) send(code);
      }}
    >
      <label for={field}>{label}</label>
      <div class={error === null ? "pill" : "pill is-wrong"}>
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
