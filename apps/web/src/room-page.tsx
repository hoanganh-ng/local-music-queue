import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";
import type { CodeRefusal } from "./join-panel.tsx";
import { OnePanel } from "./one-panel.tsx";
import { RoomContents } from "./room-contents.tsx";
import { RoomVisit, type Target } from "./room-visit.ts";
import { elsewhereHeading, SignIn, useHeldBack } from "./sign-in.tsx";
import { Moon, SleepingRoom } from "./sleeping-room.tsx";
import { useSongColour } from "./use-song-colour.ts";
import { wordsFor } from "./wording.ts";

type Props = {
  environment: Environment;
  target: Target;
  showCode: (code: string) => void;
  onRefused: (refusal: CodeRefusal) => void;
};

// Refusals about the code itself, which is better corrected where it is typed.
const sentHome = ["no-such-room", "too-many-attempts"];

export function RoomPage({ environment, target, showCode, onRefused }: Props) {
  const visit = useVisit({ environment, target, showCode, onRefused });
  const shown = visit?.state.phase === "connected" ? visit.state.connection.state : null;
  useTurnFocus(shown?.sleeping?.turn ?? shown?.view?.turn);
  const [isHeldBack, insist] = useHeldBack(environment.userAgent);
  if (visit === null) return null;
  const { state } = visit;
  const connection = state.phase === "connected" ? state.connection : null;
  const status = connection?.state.status;
  // One panel for all of these, so that its status element stays and the next heading is heard.
  const panel = (content: PanelContent) => <Panel environment={environment} {...content} />;

  if (state.phase === "sign-in" || status === "signed-out") {
    return panel(invitation({ environment, code: visit.code, isHeldBack, insist }));
  }
  if (state.phase === "refused" && state.reason === "room-sleeping") {
    return panel({
      heading: "This room is sleeping",
      reason: "Try again when it is awake.",
      art: <Moon />,
    });
  }
  if (state.phase === "refused") {
    return panel({
      heading: "Could not join the room",
      reason: wordsFor(state.reason),
      children: state.reason === "try-again" && (
        <button type="button" class="btn main" onClick={() => void visit.join()}>
          Try again
        </button>
      ),
    });
  }
  if (status === "ended") return panel({ heading: "The room has ended" });
  if (status === "not-a-member") return panel({ heading: "You are not in this room" });
  const { view = null, sleeping = null } = connection?.state ?? {};
  if (state.phase === "connected" && sleeping !== null) {
    const { room } = state;
    const signIn = () => visit.askToSignIn();
    const shown = { connection: state.connection, sleeping, room, environment, signIn };
    return <SleepingRoom {...shown} />;
  }
  if (connection === null || view === null) return panel({ heading: "Connecting…" });
  // A turn that was missed drops what was open on the page, as one that was seen does.
  return (
    <RoomContents key={view.turn} connection={connection} view={view} environment={environment} />
  );
}

type PanelContent = {
  heading: string;
  reason?: string;
  art?: preact.ComponentChildren;
  children?: preact.ComponentChildren;
};

/** A panel in place of the room. It has no song, so it takes our own colour. */
function Panel({ environment, ...content }: PanelContent & { environment: Environment }) {
  useSongColour(environment, null);
  return <OnePanel {...content} />;
}

type Invitation = {
  environment: Environment;
  /** Unknown when a session ends before a started room has shown itself. */
  code: string | null;
  isHeldBack: boolean;
  insist: () => void;
};

function invitation({ environment, code, isHeldBack, insist }: Invitation): PanelContent {
  const path = code === null ? "/" : `/r/${encodeURIComponent(code)}`;
  const heading = code === null ? "Sign in" : `Join room ${code}`;
  return {
    heading: isHeldBack ? elsewhereHeading : heading,
    children: (
      <>
        {!isHeldBack && <p class="lead">Sign in, then add songs for everyone to hear.</p>}
        <SignIn
          returnPath={path}
          isHeldBack={isHeldBack}
          insist={insist}
          // From the code and not the address, so that no query text is passed on.
          link={code === null ? window.location.origin : `${window.location.origin}${path}`}
          code={code ?? undefined}
          copy={environment.copy}
        />
      </>
    ),
  };
}

/**
 * A room that falls asleep or wakes takes the page away with the focus on it. The new page's
 * heading takes it then. Who had no focus is left alone.
 */
function useTurnFocus(turn: number | undefined) {
  const before = useRef(turn);
  const hadFocus = useRef(false);
  // Read while drawing, which is before the old controls are taken away.
  if (before.current !== turn) hadFocus.current = document.activeElement !== document.body;
  useLayoutEffect(() => {
    const was = before.current;
    before.current = turn;
    if (was === turn || was === undefined || !hadFocus.current) return;
    const now = document.activeElement;
    if (now !== null && now !== document.body && now.isConnected) return;
    document.querySelector<HTMLElement>("h1[tabindex]")?.focus();
  }, [turn]);
}

/** Keeps one visit for as long as the page shows its room, and draws again when it changes. */
function useVisit({ environment, target, showCode, onRefused }: Props) {
  const [visit, setVisit] = useState<RoomVisit | null>(null);
  const [, setChanges] = useState(0);

  useLayoutEffect(() => {
    const opened = new RoomVisit(environment, target, showCode);
    const changed = () => setChanges((count) => count + 1);
    let stopFollowing = () => {};
    const follow = () => {
      stopFollowing();
      const { state } = opened;
      if (state.phase === "refused" && sentHome.includes(state.reason) && "code" in target) {
        onRefused({ code: target.code, reason: state.reason });
        return;
      }
      stopFollowing = state.phase === "connected" ? state.connection.onChange(changed) : () => {};
      changed();
    };
    opened.onChange(follow);
    follow();
    setVisit(opened);
    const wake = () => {
      if (document.visibilityState === "visible") opened.wake();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    const stopListening = environment.channel.onSignedOut(() => opened.signOut());
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      stopListening();
      opened.close();
    };
  }, [environment, target]);

  return visit;
}
