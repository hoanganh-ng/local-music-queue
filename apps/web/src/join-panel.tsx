import { useLayoutEffect, useRef } from "preact/hooks";
import { CodeForm } from "./code-form.tsx";
import { Icon } from "./icon.tsx";
import type { LastRoom } from "./remembered-rooms.ts";
import { Sleeves } from "./sleeves.tsx";
import { wordsFor } from "./wording.ts";

/** A code that did not lead to a room, and the cloud's reason. */
export type CodeRefusal = { readonly code: string; readonly reason: string };

type Props = {
  last: LastRoom | null;
  refusal: CodeRefusal | null;
  join: (code: string) => void;
};

export function JoinPanel({ last, refusal, join }: Props) {
  const isBack = last !== null;
  const panel = useRef<HTMLElement>(null);
  // So that a screen reader reads the refused code and why. Only as Home opens.
  useLayoutEffect(() => {
    const input = panel.current?.querySelector("input");
    if (refusal === null || !input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, []);
  return (
    <section class="join" ref={panel}>
      <Sleeves />
      <h1>{isBack ? "Welcome back" : "Pick the music together"}</h1>
      <p class="lead">
        {isBack
          ? "Go straight back, or join another room."
          : "Enter the room code, or ask whoever has the speaker."}
      </p>
      {last !== null && (
        <button type="button" class="btn back" onClick={() => join(last.code)}>
          <span>
            <small>Back to your last room</small>{" "}
            {last.name === null ? <b class="code">{last.code}</b> : <b dir="auto">{last.name}</b>}
          </span>
          <Icon name="arrow" />
        </button>
      )}
      <CodeForm
        label={isBack ? "Another room's code" : "Room code"}
        hint="ABC234"
        action="Join"
        isBusy={false}
        error={refusal === null ? null : wordsForCode(refusal.reason)}
        value={refusal?.code ?? ""}
        send={(code) => join(code.toUpperCase())}
      />
    </section>
  );
}

// Said here and not in wording.ts, because it asks to use this field.
function wordsForCode(reason: string): string {
  if (reason !== "no-such-room") return wordsFor(reason);
  return "No open room has this code. Check it and try again.";
}
