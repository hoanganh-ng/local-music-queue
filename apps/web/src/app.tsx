import { useEffect, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { HomePage } from "./home-page.tsx";
import type { CodeRefusal } from "./join-panel.tsx";
import { RoomPage } from "./room-page.tsx";
import type { Target } from "./room-visit.ts";

export type { Environment };

export function App({ environment }: { environment: Environment }) {
  // A refused code is kept beside the target, only until the person goes somewhere else.
  const [{ target, refusal }, setPlace] = useState(() => placeAt(window.location.pathname));

  useEffect(() => {
    const read = () => setPlace(placeAt(window.location.pathname));
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  const open = (next: Target) => {
    // A started room has no address until its first view gives the code.
    if ("code" in next) window.history.pushState(null, "", `/r/${encodeURIComponent(next.code)}`);
    setPlace({ target: next, refusal: null });
  };
  const showCode = (code: string) => {
    const path = `/r/${code}`;
    if (window.location.pathname === "/") window.history.pushState(null, "", path);
    else window.history.replaceState(null, "", path);
  };

  const refuse = (refused: CodeRefusal) => {
    // Replaced, so that Back does not return to the refused link.
    window.history.replaceState(null, "", "/");
    setPlace({ target: null, refusal: refused });
  };

  if (target === null) {
    return <HomePage environment={environment} open={open} refusal={refusal} />;
  }
  return (
    <RoomPage environment={environment} target={target} showCode={showCode} onRefused={refuse} />
  );
}

function placeAt(path: string): { target: Target | null; refusal: CodeRefusal | null } {
  return { target: targetOf(path), refusal: null };
}

function targetOf(path: string): Target | null {
  const code = /^\/r\/([^/]+)\/?$/.exec(path)?.[1];
  if (code === undefined) return null;
  try {
    return { code: decodeURIComponent(code).toUpperCase() };
  } catch {
    return { code };
  }
}
