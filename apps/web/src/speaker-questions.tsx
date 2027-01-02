import { useMemo, useRef } from "preact/hooks";
import { Modal } from "./modal.tsx";
import { NameWindow } from "./name-window.tsx";
import { onePress } from "./one-press.ts";
import type { Switch } from "./switch-question.ts";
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
        question={question?.kind === "switch" ? question : null}
        isBusy={isBusy}
        opener={opener}
        agree={() => void visit.starting.confirm()}
        cancel={() => visit.change.cancel()}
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

type SwitchProps = {
  question: Switch | null;
  isBusy: boolean;
  agree(): void;
  cancel(): void;
  opener: preact.RefObject<HTMLButtonElement | null>;
};

/** Asked on Home and on the page of a sleeping room. */
export function SwitchQuestion({ question, isBusy, agree, cancel, opener }: SwitchProps) {
  const verb = question?.wakes == null ? "Start" : "Wake";
  const words = (
    <>
      {verb} <bdi>{question?.called}</bdi>
    </>
  );
  return (
    <Modal
      isOpen={question !== null}
      heading={<>{words}?</>}
      opener={opener}
      close={cancel}
      isHeld={isBusy}
    >
      <p>
        The room at <bdi>{question?.sleepsCalled}</bdi> goes to sleep. Its songs are kept.
      </p>
      <Choices isBusy={isBusy} cancel={cancel} go={agree}>
        {/* One piece, or the button's gap would stand between the words. */}
        <span>{words}</span>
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
        {question?.room != null && "Its room, with its songs and its link, is gone for good. "}
        The speaker forgets its name and goes back to showing a pairing code.
      </p>
      {question !== null && question.error !== null && (
        <p class="refused" role="alert">
          {question.error}
        </p>
      )}
      <Choices
        isBusy={isBusy}
        cancel={() => visit.change.cancel()}
        go={() => void visit.change.unpair()}
      >
        Unpair
      </Choices>
    </Modal>
  );
}

type ChoicesProps = {
  isBusy: boolean;
  cancel: () => void;
  go: () => void;
  children: preact.ComponentChildren;
};

function Choices({ isBusy, cancel, go, children }: ChoicesProps) {
  return (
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
      <button type="button" class="btn main" aria-disabled={isBusy || undefined} {...onePress(go)}>
        {children}
      </button>
    </div>
  );
}
