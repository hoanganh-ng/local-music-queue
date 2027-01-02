import { useId, useLayoutEffect, useRef } from "preact/hooks";
import { CodeForm } from "./code-form.tsx";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";
import { InstallLine } from "./install-line.tsx";
import { elsewhereHeading, SignIn, useHeldBack } from "./sign-in.tsx";
import type { Speaker } from "./speaker.ts";
import { SpeakerLinks, SpeakerQuestions, useOpeners } from "./speaker-questions.tsx";
import type { HomeState, HomeVisit } from "./use-home.ts";

type Props = {
  environment: Environment;
  visit: HomeVisit;
  hasFailedSignIn: boolean;
  openRoom: (room: string) => void;
};

const states: Record<Speaker["status"], string> = {
  unpaired: "",
  looking: "Looking for your speaker…",
  ready: "Speaker ready",
  offline: "Speaker offline",
  open: "Your room is open",
};

export function SpeakerPanel({ environment, visit, hasFailedSignIn, openRoom }: Props) {
  const { account, notice, question, moving } = visit.state;
  const speaker = account.phase === "signed-in" ? account.speaker : null;
  const view = moving !== null ? "moving" : (speaker?.status ?? account.phase);
  const panel = useHeadingFocus(view, question !== null);
  const openers = useOpeners();
  const isPaired = speaker !== null && speaker.status !== "unpaired";
  return (
    <section class="mine" ref={panel}>
      {/* Always here, so that a screen reader hears what changes in it. */}
      <div role="status">
        {notice !== null && <p class="done">{notice}</p>}
        {account.phase === "loading" && <p>Loading…</p>}
        {/* Not over the steps, where it would seem to be about the new speaker. */}
        {isPaired && moving === null && (
          <p class={`state is-${speaker.status}`}>{states[speaker.status]}</p>
        )}
      </div>
      {account.phase === "signed-out" && (
        <Invitation environment={environment} hasFailedSignIn={hasFailedSignIn} />
      )}
      {account.phase === "unknown" && <Unknown visit={visit} />}
      {moving !== null && <Moving environment={environment} visit={visit} />}
      {moving === null && speaker !== null && (
        <Usual environment={environment} visit={visit} speaker={speaker} openRoom={openRoom} />
      )}
      {moving === null && isPaired && account.phase === "signed-in" && account.pairing !== null && (
        <SpeakerLinks visit={visit} openers={openers} />
      )}
      <SpeakerQuestions visit={visit} openers={openers} />
    </section>
  );
}

type UsualProps = {
  environment: Environment;
  visit: HomeVisit;
  speaker: Speaker;
  openRoom: (room: string) => void;
};

function Usual({ environment, visit, speaker, openRoom }: UsualProps) {
  if (speaker.status === "unpaired") {
    return (
      <>
        <Heading>Connect your speaker</Heading>
        <Pairing
          environment={environment}
          state={visit.state}
          send={(code) => void visit.pair(code)}
        />
      </>
    );
  }
  if (speaker.status !== "open") return <Start visit={visit} status={speaker.status} />;
  return (
    <OpenRoom
      code={speaker.code}
      problem={visit.state.problem}
      open={() => openRoom(speaker.room)}
    />
  );
}

function Moving({ environment, visit }: { environment: Environment; visit: HomeVisit }) {
  return (
    <>
      <Heading>Connect another speaker</Heading>
      <Pairing
        environment={environment}
        state={visit.state}
        send={(code) => void visit.change.replace(code)}
      />
      <div class="links">
        <button
          type="button"
          class="btn plain"
          aria-disabled={visit.state.isBusy || undefined}
          onClick={() => visit.change.keep()}
        >
          Keep the speaker I have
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
  state: HomeState;
  send: (code: string) => void;
};

function Pairing({ environment, state, send }: PairingProps) {
  const install = useId();
  return (
    <>
      <ol>
        <li>
          <p id={install}>Install the player on the Linux computer beside your speaker.</p>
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
        isBusy={state.isBusy}
        isEdged
        error={state.pairingError}
        value=""
        send={send}
      />
      <Problem text={state.problem} />
    </>
  );
}

type OpenRoomProps = { code: string; problem: string | null; open: () => void };

function OpenRoom({ code, problem, open }: OpenRoomProps) {
  return (
    <>
      <Heading>Room {code}</Heading>
      <p class="lead">Add songs or end the room from its page.</p>
      <button type="button" class="btn main huge" onClick={open}>
        Open your room
        <Icon name="arrow" />
      </button>
      <Problem text={problem} />
    </>
  );
}

function Start({ visit, status }: { visit: HomeVisit; status: "looking" | "ready" | "offline" }) {
  const { isBusy, problem, isCheckingByHand } = visit.state;
  const isOffline = status === "offline";
  // While looking, the second try comes by itself. Only a failed one leaves it to the person.
  // The button stays while it is being answered, or the focus on it would be lost.
  const hasFailed = problem !== null || isCheckingByHand;
  const canCheck = isOffline || (status === "looking" && hasFailed);
  return (
    <>
      <Heading>{isOffline ? "Your speaker is not connected" : "Start a room"}</Heading>
      <p class="lead">
        {isOffline
          ? "Check that its computer is on, online, and running the player."
          : "People around you join with a code and add songs."}
      </p>
      <div class="actions">
        <button
          type="button"
          class="btn main huge"
          disabled={status !== "ready"}
          // Not `disabled` while busy, which would drop the focus.
          aria-disabled={isBusy || undefined}
          onClick={() => void visit.start()}
        >
          Start room
        </button>
        {canCheck && (
          <button type="button" class="btn plain" onClick={() => void visit.checkAgain()}>
            Check again
          </button>
        )}
      </div>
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
 * and on the way to another speaker, it does so even where a click gave nothing the focus.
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
    const isOwed = hadFocus.current || (was.isAsked && !isAsked) || view === "moving";
    if (isOwed && !isKept) panel.current?.querySelector("h2")?.focus();
  }, [view, isAsked]);
  return panel;
}
