import { useLayoutEffect, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { RoomContents } from "./room-contents.tsx";
import { RoomVisit, type Target } from "./room-visit.ts";
import { SignIn } from "./sign-in.tsx";
import { wordsFor } from "./wording.ts";

type Props = { environment: Environment; target: Target; showCode: (code: string) => void };

export function RoomPage({ environment, target, showCode }: Props) {
  const visit = useVisit(environment, target, showCode);
  if (visit === null) return null;
  const { state } = visit;
  const connection = state.phase === "connected" ? state.connection : null;
  const status = connection?.state.status;

  if (state.phase === "sign-in" || status === "signed-out") {
    const code = "code" in target ? target.code : connection?.state.view?.code;
    return (
      <main>
        <h1>Sign in to join</h1>
        <SignIn returnPath={code === undefined ? "/" : `/r/${encodeURIComponent(code)}`} />
      </main>
    );
  }
  if (state.phase === "refused") {
    return (
      <Notice text={wordsFor(state.reason)}>
        {state.reason === "try-again" && (
          <button type="button" onClick={() => void visit.join()}>
            Try again
          </button>
        )}
      </Notice>
    );
  }
  if (status === "ended") return <Notice text="The room has ended." />;
  if (status === "not-a-member") return <Notice text="You are not in this room." />;
  if (connection === null || connection.state.view === null) return <Notice text="Connecting…" />;
  return (
    <RoomContents connection={connection} view={connection.state.view} copy={environment.copy} />
  );
}

function Notice({ text, children }: { text: string; children?: preact.ComponentChildren }) {
  return (
    <main>
      <p role="status">{text}</p>
      {children}
      <a href="/">Home</a>
    </main>
  );
}

/** Keeps one visit for as long as the page shows its room, and draws again when it changes. */
function useVisit(environment: Environment, target: Target, showCode: (code: string) => void) {
  const [visit, setVisit] = useState<RoomVisit | null>(null);
  const [, setChanges] = useState(0);

  useLayoutEffect(() => {
    const opened = new RoomVisit(environment, target, showCode);
    const changed = () => setChanges((count) => count + 1);
    let stopFollowing = () => {};
    const follow = () => {
      stopFollowing();
      const { state } = opened;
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
