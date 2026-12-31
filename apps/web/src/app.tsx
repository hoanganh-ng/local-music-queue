import { useEffect, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { HomePage } from "./home-page.tsx";
import { RoomPage } from "./room-page.tsx";
import type { Target } from "./room-visit.ts";

export type { Environment };

export function App({ environment }: { environment: Environment }) {
  const [target, setTarget] = useState(() => targetOf(window.location.pathname));

  useEffect(() => {
    const read = () => setTarget(targetOf(window.location.pathname));
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  const open = (next: Target) => {
    // A started room has no address until its first view gives the code.
    if ("code" in next) window.history.pushState(null, "", `/r/${encodeURIComponent(next.code)}`);
    setTarget(next);
  };
  const showCode = (code: string) => {
    const path = `/r/${code}`;
    if (window.location.pathname === "/") window.history.pushState(null, "", path);
    else window.history.replaceState(null, "", path);
  };

  if (target === null) return <HomePage environment={environment} open={open} refusal={null} />;
  return <RoomPage environment={environment} target={target} showCode={showCode} />;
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
