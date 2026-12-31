import { useLayoutEffect, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";
import type { CodeRefusal } from "./join-panel.tsx";
import { OnePanel } from "./one-panel.tsx";
import { RoomContents } from "./room-contents.tsx";
import { RoomVisit, type Target } from "./room-visit.ts";
import { elsewhereHeading, SignIn, useHeldBack } from "./sign-in.tsx";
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
  if (visit === null) return null;
  const { state } = visit;
  const connection = state.phase === "connected" ? state.connection : null;
  const status = connection?.state.status;

  if (state.phase === "sign-in" || status === "signed-out") {
    const code = "code" in target ? target.code : connection?.state.view?.code;
    return <Invite environment={environment} code={code} />;
  }
  if (state.phase === "refused") {
    return (
      <Panel environment={environment} heading="Could not join the room">
        <p class="lead" role="status">
          {wordsFor(state.reason)}
        </p>
        {state.reason === "try-again" && (
          <button type="button" class="btn main" onClick={() => void visit.join()}>
            Try again
          </button>
        )}
      </Panel>
    );
  }
  if (status === "ended") return <Panel environment={environment} heading="The room has ended" />;
  if (status === "not-a-member") {
    return <Panel environment={environment} heading="You are not in this room" />;
  }
  if (connection === null || connection.state.view === null) {
    return <Panel environment={environment} heading="Connecting…" />;
  }
  return (
    <RoomContents connection={connection} view={connection.state.view} environment={environment} />
  );
}

type PanelProps = {
  environment: Environment;
  heading: string;
  children?: preact.ComponentChildren;
};

/** A panel in place of the room. It has no song, so it takes our own colour. */
function Panel({ environment, heading, children }: PanelProps) {
  useSongColour(environment, null);
  return <OnePanel heading={heading}>{children}</OnePanel>;
}

/** The code is unknown when a session ends before a started room has shown itself. */
function Invite({ environment, code }: { environment: Environment; code: string | undefined }) {
  const [isHeldBack, insist] = useHeldBack(environment.userAgent);
  const path = code === undefined ? "/" : `/r/${encodeURIComponent(code)}`;
  const heading = code === undefined ? "Sign in" : `Join room ${code}`;
  return (
    <Panel environment={environment} heading={isHeldBack ? elsewhereHeading : heading}>
      {!isHeldBack && <p class="lead">Sign in, then add songs for everyone to hear.</p>}
      <SignIn
        returnPath={path}
        isHeldBack={isHeldBack}
        insist={insist}
        // From the code and not the address, so that no query text is passed on.
        link={code === undefined ? window.location.origin : `${window.location.origin}${path}`}
        code={code}
        copy={environment.copy}
      />
      {!isHeldBack && (
        <p class="small">
          We keep your name and picture so people can see who added a song. We do not keep your
          email.
        </p>
      )}
    </Panel>
  );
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
