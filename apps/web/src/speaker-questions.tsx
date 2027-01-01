import { useRef } from "preact/hooks";
import { Modal } from "./modal.tsx";
import type { HomeVisit } from "./use-home.ts";

/** The two buttons, which each question gives the focus back to. */
export function useOpeners() {
  return {
    replace: useRef<HTMLButtonElement>(null),
    unpair: useRef<HTMLButtonElement>(null),
  };
}

type Props = { visit: HomeVisit; openers: ReturnType<typeof useOpeners> };

export function SpeakerLinks({ visit, openers }: Props) {
  const { isBusy } = visit.state;
  return (
    <div class="links">
      <button
        type="button"
        class="btn plain"
        ref={openers.replace}
        onClick={() => visit.change.ask("replace")}
      >
        Use another speaker
      </button>
      <button
        type="button"
        class="btn plain"
        ref={openers.unpair}
        // Seen if a browser closed the question while it was being answered.
        aria-disabled={isBusy || undefined}
        onClick={() => visit.change.ask("unpair")}
      >
        Unpair
      </button>
    </div>
  );
}

/** Apart from the buttons, so that a dialog can close properly after they are gone. */
export function SpeakerQuestions({ visit, openers }: Props) {
  const { question, isBusy } = visit.state;
  const cancel = () => visit.change.cancel();
  return (
    <>
      <Modal
        isOpen={question?.kind === "replace"}
        heading="Use another speaker?"
        opener={openers.replace}
        close={cancel}
      >
        <p>This ends your open room, if you have one, and disconnects the speaker you use now.</p>
        <div class="choices">
          <button type="button" class="btn" onClick={cancel}>
            Cancel
          </button>
          <button type="button" class="btn main" onClick={() => visit.change.goOn()}>
            Continue
          </button>
        </div>
      </Modal>
      <Modal
        isOpen={question?.kind === "unpair"}
        heading="Unpair this speaker?"
        opener={openers.unpair}
        close={cancel}
        isHeld={isBusy}
      >
        <p>
          This ends your open room, if you have one. The speaker goes back to showing a pairing
          code.
        </p>
        {question !== null && question.error !== null && (
          <p class="refused" role="alert">
            {question.error}
          </p>
        )}
        <div class="choices">
          <button
            type="button"
            class="btn"
            aria-disabled={isBusy || undefined}
            onClick={() => {
              if (!isBusy) cancel();
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn main"
            aria-disabled={isBusy || undefined}
            onClick={() => void visit.change.unpair()}
          >
            Unpair
          </button>
        </div>
      </Modal>
    </>
  );
}
