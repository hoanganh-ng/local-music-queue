import { useLayoutEffect, useState } from "preact/hooks";
import type { Environment } from "./environment.ts";

/** Draws the caller again once a second while it is wanted, and nothing else on the page. */
export function useEverySecond(environment: Environment, isWanted: boolean): void {
  const [, setSeconds] = useState(0);
  useLayoutEffect(() => {
    if (!isWanted) return;
    let cancel: () => void;
    const wait = () => {
      cancel = environment.later(1000, () => {
        setSeconds((seconds) => seconds + 1);
        wait();
      });
    };
    wait();
    return () => cancel();
  }, [environment, isWanted]);
}
