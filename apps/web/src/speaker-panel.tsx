import { useLayoutEffect, useRef } from "preact/hooks";
import { CodeForm } from "./code-form.tsx";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";
import { elsewhereHeading, SignIn, useHeldBack } from "./sign-in.tsx";
import type { HomeState, HomeVisit, Speaker } from "./use-home.ts";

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
  const { account, notice } = visit.state;
  const speaker = account.phase === "signed-in" ? account.speaker : null;
  const panel = useHeadingFocus(speaker?.status ?? account.phase);
  return (
    <section class="mine" ref={panel}>
      {/* Always here, so that a screen reader hears what changes in it. */}
      <div role="status">
        {notice !== null && <p class="done">{notice}</p>}
        {account.phase === "loading" && <p>Loading…</p>}
        {speaker !== null && speaker.status !== "unpaired" && (
          <p class={`state is-${speaker.status}`}>{states[speaker.status]}</p>
        )}
      </div>
      {account.phase === "signed-out" && (
        <Invitation environment={environment} hasFailedSignIn={hasFailedSignIn} />
      )}
      {account.phase === "unknown" && <Unknown visit={visit} />}
      {speaker?.status === "unpaired" && <Pairing visit={visit} state={visit.state} />}
      {speaker?.status === "open" && (
        <OpenRoom
          code={speaker.code}
          problem={visit.state.problem}
          open={() => openRoom(speaker.room)}
        />
      )}
      {speaker !== null && speaker.status !== "open" && speaker.status !== "unpaired" && (
        <Start visit={visit} status={speaker.status} />
      )}
    </section>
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

function Pairing({ visit, state }: { visit: HomeVisit; state: HomeState }) {
  return (
    <>
      <Heading>Connect your speaker</Heading>
      <ol>
        <li>
          <p>Install the player on the Linux computer beside your speaker.</p>
        </li>
        <li>
          <p>Start it. It shows a pairing code.</p>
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
        send={(code) => void visit.pair(code)}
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

/** Moves the focus to the heading when what had it goes away as the panel changes. */
function useHeadingFocus(shown: string) {
  const panel = useRef<HTMLElement>(null);
  const hadFocus = useRef(false);
  const before = useRef(shown);
  // Read while drawing, which is before the old controls are taken away.
  const focused = document.activeElement;
  if (panel.current?.contains(focused)) hadFocus.current = true;
  else if (focused !== document.body) hadFocus.current = false;
  useLayoutEffect(() => {
    if (before.current === shown) return;
    before.current = shown;
    const now = document.activeElement;
    const isKept = panel.current?.contains(now) && !now?.matches(":disabled");
    if (hadFocus.current && !isKept) panel.current?.querySelector("h2")?.focus();
  }, [shown]);
  return panel;
}
