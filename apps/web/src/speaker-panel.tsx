import { useId, useLayoutEffect, useRef } from "preact/hooks";
import { CodeForm } from "./code-form.tsx";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";
import { InstallLine } from "./install-line.tsx";
import { elsewhereHeading, SignIn, useHeldBack } from "./sign-in.tsx";
import { isAbsent } from "./speaker.ts";
import { SpeakerCards } from "./speaker-cards.tsx";
import { SpeakerQuestions } from "./speaker-questions.tsx";
import type { Account, HomeVisit } from "./use-home.ts";

type Props = {
  environment: Environment;
  visit: HomeVisit;
  hasFailedSignIn: boolean;
  openRoom: (room: string) => void;
};

export function SpeakerPanel({ environment, visit, hasFailedSignIn, openRoom }: Props) {
  const { account, notice, question, isAdding } = visit.state;
  const speakers = account.phase === "signed-in" ? account.speakers : null;
  const panel = useHeadingFocus(viewOf(account, isAdding), question !== null);
  return (
    <section class="mine" ref={panel}>
      {/* Always here, so that a screen reader hears what changes in it. */}
      <div role="status">
        {notice !== null && <p class="done">{notice}</p>}
        {account.phase === "loading" && <p>Loading…</p>}
      </div>
      {account.phase === "signed-out" && (
        <Invitation environment={environment} hasFailedSignIn={hasFailedSignIn} />
      )}
      {account.phase === "unknown" && <Unknown visit={visit} />}
      {speakers?.length === 0 && (
        <>
          <Heading>Connect your speaker</Heading>
          <Pairing environment={environment} visit={visit} />
        </>
      )}
      {speakers !== null && speakers.length > 0 && isAdding && (
        <Adding environment={environment} visit={visit} />
      )}
      {account.phase === "signed-in" && account.speakers.length > 0 && !isAdding && (
        <Speakers visit={visit} account={account} openRoom={openRoom} />
      )}
      <SpeakerQuestions visit={visit} panel={panel} />
    </section>
  );
}

/** What is shown, as far as a change in it can take away the control that has the focus. */
function viewOf(account: Account, isAdding: boolean): string {
  if (account.phase !== "signed-in") return account.phase;
  if (isAdding) return "adding";
  const { speakers, isLooking } = account;
  const states = speakers.map((each) => [
    each.pairing,
    each.isWaiting,
    each.room?.id ?? null,
    each.sleeping?.id ?? null,
  ]);
  return JSON.stringify([isLooking, states]);
}

type SpeakersProps = {
  visit: HomeVisit;
  account: Extract<Account, { phase: "signed-in" }>;
  openRoom: (room: string) => void;
};

function Speakers({ visit, account, openRoom }: SpeakersProps) {
  const { speakers, isLooking } = account;
  const { problem, isCheckingByHand } = visit.state;
  const isAway = speakers.some(isAbsent) && !isLooking;
  // While looking, the second try comes by itself. Only a failed one leaves it to the person.
  // The button stays while it is being answered, or the focus on it would be lost.
  const hasFailed = problem !== null || isCheckingByHand;
  const canCheck = isAway || (speakers.some(isAbsent) && hasFailed);
  const several = speakers.length > 1;
  const usual = several
    ? "One room open at a time."
    : "Start a room, and people around you add songs.";
  return (
    <>
      <Heading>{several ? "Your speakers" : "Your speaker"}</Heading>
      <p class="lead">
        {isAway ? "Check that its computer is on, online, and running the player." : usual}
      </p>
      {canCheck && (
        <div class="links">
          <button type="button" class="btn plain" onClick={() => void visit.checkAgain()}>
            Check again
          </button>
        </div>
      )}
      <SpeakerCards visit={visit} speakers={speakers} isLooking={isLooking} openRoom={openRoom} />
      <Problem text={problem} />
      <div class="links">
        <button type="button" class="btn plain" onClick={() => visit.change.add()}>
          <Icon name="add" />
          Add a speaker
        </button>
      </div>
    </>
  );
}

function Adding({ environment, visit }: { environment: Environment; visit: HomeVisit }) {
  return (
    <>
      <Heading>Add a speaker</Heading>
      <Pairing environment={environment} visit={visit} isAnother />
      <div class="links">
        <button
          type="button"
          class="btn plain"
          aria-disabled={visit.state.isBusy || undefined}
          onClick={() => visit.change.cancelAdding()}
        >
          Cancel
        </button>
      </div>
    </>
  );
}

/** A panel's heading, which can be given the focus when the control that had it is gone. */
function Heading({ children }: { children: preact.ComponentChildren }) {
  return <h2 tabIndex={-1}>{children}</h2>;
}

type InvitationProps = { environment: Environment; hasFailedSignIn: boolean };

function Invitation({ environment, hasFailedSignIn }: InvitationProps) {
  const [isHeldBack, insist] = useHeldBack(environment.userAgent);
  return (
    <>
      <Heading>Have a speaker?</Heading>
      <p class="lead">
        Start a room for the people around you. You need a Linux computer connected to the speaker.
      </p>
      <div class="sign-in">
        {isHeldBack && <h3>{elsewhereHeading}</h3>}
        <SignIn
          returnPath="/"
          isHeldBack={isHeldBack}
          insist={insist}
          link={window.location.origin}
          copy={environment.copy}
        />
        {hasFailedSignIn && <Problem text="Sign-in failed. Try again." />}
      </div>
    </>
  );
}

function Unknown({ visit }: { visit: HomeVisit }) {
  return (
    <>
      <Heading>Your speaker</Heading>
      <Problem text={visit.state.problem} />
      <button type="button" class="btn main huge" onClick={() => void visit.load()}>
        Try again
      </button>
    </>
  );
}

type PairingProps = {
  environment: Environment;
  visit: HomeVisit;
  isAnother?: boolean;
};

function Pairing({ environment, visit, isAnother }: PairingProps) {
  const install = useId();
  const { isBusy, pairingError, problem } = visit.state;
  return (
    <>
      <ol>
        <li>
          <p id={install}>
            Install the player on the Linux computer beside {isAnother ? "that" : "your"} speaker.
          </p>
          <InstallLine environment={environment} namedBy={install} />
        </li>
        <li>
          <p>
            It shows a pairing code. Later, <code>mueue status</code> shows it again.
          </p>
        </li>
        <li>
          <p>Enter that code here.</p>
        </li>
      </ol>
      <CodeForm
        label="Pairing code"
        hint="ABCD2345"
        action="Pair"
        isBusy={isBusy}
        isEdged
        error={pairingError}
        value=""
        send={(code) => void visit.change.pair(code)}
      />
      <Problem text={problem} />
    </>
  );
}

function Problem({ text }: { text: string | null }) {
  if (text === null) return null;
  return (
    <p class="notice" role="alert">
      <Icon name="alert" />
      {text}
    </p>
  );
}

/**
 * Moves the focus to the heading when what had it goes away as the panel changes. After a question,
 * and on the way to one more speaker, it does so even where a click gave nothing the focus.
 */
function useHeadingFocus(view: string, isAsked: boolean) {
  const panel = useRef<HTMLElement>(null);
  const hadFocus = useRef(false);
  const before = useRef({ view, isAsked });
  // Read while drawing, which is before the old controls are taken away.
  const focused = document.activeElement;
  if (panel.current?.contains(focused)) hadFocus.current = true;
  else if (focused !== document.body) hadFocus.current = false;
  useLayoutEffect(() => {
    const was = before.current;
    if (was.view === view && was.isAsked === isAsked) return;
    before.current = { view, isAsked };
    const now = document.activeElement;
    const isGone = now?.matches(":disabled") || now?.closest("dialog:not([open])");
    const isKept = panel.current?.contains(now) && !isGone;
    // A closing dialog has already given the focus back to its button, if that is still there.
    const isOwed = hadFocus.current || (was.isAsked && !isAsked) || view === "adding";
    if (isOwed && !isKept) panel.current?.querySelector("h2")?.focus();
  }, [view, isAsked]);
  return panel;
}
