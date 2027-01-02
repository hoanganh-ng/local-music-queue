import { useMemo, useRef } from "preact/hooks";
import { Modal } from "./modal.tsx";
import { NameWindow } from "./name-window.tsx";
import { onePress } from "./one-press.ts";
import type { HomeVisit, Question } from "./use-home.ts";

type Props = { visit: HomeVisit; panel: preact.RefObject<HTMLElement | null> };
type Ask<Kind extends Question["kind"]> = {
  visit: HomeVisit;
  question: Extract<Question, { kind: Kind }> | null;
  opener: preact.RefObject<HTMLButtonElement | null>;
};

/** Apart from the cards, so that a dialog can close properly after its card is gone. */
export function SpeakerQuestions({ visit, panel }: Props) {
  const { question, isBusy } = visit.state;
  const opener = useOpener(panel, question);
  return (
    <>
      <SwitchQuestion
        visit={visit}
        question={question?.kind === "switch" ? question : null}
        opener={opener}
      />
      <UnpairQuestion
        visit={visit}
        question={question?.kind === "unpair" ? question : null}
        opener={opener}
      />
      <NameWindow
        isOpen={question?.kind === "name"}
        name={question?.kind === "name" ? question.name : ""}
        leave={question?.kind === "name" && question.isNew ? "Not now" : "Cancel"}
        error={question?.kind === "name" ? question.error : null}
        isBusy={isBusy}
        opener={opener}
        save={(name) => void visit.change.saveName(name)}
        close={() => visit.change.cancel()}
      />
    </>
  );
}

/**
 * Where a closing dialog gives the focus back to: the Start or the three dots of the card it was
 * about. Looked up then, because the card may be newer than the question.
 */
function useOpener(panel: Props["panel"], question: Question | null) {
  const selector = useRef("");
  if (question !== null) {
    const mark = question.kind === "switch" ? "data-start" : "data-dots";
    selector.current = `[${mark}="${question.pairing}"]`;
  }
  return useMemo(
    () => ({
      get current() {
        return panel.current?.querySelector<HTMLButtonElement>(selector.current) ?? null;
      },
    }),
    [panel],
  );
}

function SwitchQuestion({ visit, question, opener }: Ask<"switch">) {
  const { isBusy } = visit.state;
  return (
    <Modal
      isOpen={question !== null}
      heading={
        <>
          Start <bdi>{question?.called}</bdi>?
        </>
      }
      opener={opener}
      close={() => visit.change.cancel()}
      isHeld={isBusy}
    >
      <p>
        This ends the room at <bdi>{question?.sleepsCalled}</bdi>, with its waiting songs.
      </p>
      <Choices visit={visit} go={() => void visit.starting.confirm()}>
        {/* One piece, or the button's gap would stand between the words. */}
        <span>
          Start <bdi>{question?.called}</bdi>
        </span>
      </Choices>
    </Modal>
  );
}

function UnpairQuestion({ visit, question, opener }: Ask<"unpair">) {
  const { isBusy } = visit.state;
  return (
    <Modal
      isOpen={question !== null}
      heading={
        <>
          Unpair <bdi>{question?.called}</bdi>?
        </>
      }
      opener={opener}
      close={() => visit.change.cancel()}
      isHeld={isBusy}
    >
      <p>
        This ends its open room, if it has one. The speaker forgets its name and goes back to
        showing a pairing code.
      </p>
      {question !== null && question.error !== null && (
        <p class="refused" role="alert">
          {question.error}
        </p>
      )}
      <Choices visit={visit} go={() => void visit.change.unpair()}>
        Unpair
      </Choices>
    </Modal>
  );
}

type ChoicesProps = { visit: HomeVisit; go: () => void; children: preact.ComponentChildren };

function Choices({ visit, go, children }: ChoicesProps) {
  const { isBusy } = visit.state;
  return (
    <div class="choices">
      <button
        type="button"
        class="btn"
        aria-disabled={isBusy || undefined}
        onClick={() => {
          if (!isBusy) visit.change.cancel();
        }}
      >
        Cancel
      </button>
      <button type="button" class="btn main" aria-disabled={isBusy || undefined} {...onePress(go)}>
        {children}
      </button>
    </div>
  );
}
