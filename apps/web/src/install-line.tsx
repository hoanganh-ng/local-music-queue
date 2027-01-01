import { useLayoutEffect, useRef } from "preact/hooks";
import type { Environment } from "./environment.ts";
import { type Copying, useCopy } from "./use-copy.ts";

type Props = {
  environment: Environment;
  /** The sentence that says what the line is for, so the line needs no name of its own. */
  namedBy: string;
};

/** The one line that installs the player from this site, with a button that copies it. */
export function InstallLine({ environment, namedBy }: Props) {
  const line = `curl -fsSL ${window.location.origin}/install.sh | bash`;
  const box = useRef<HTMLDivElement>(null);
  const { copying, press, forget } = useCopy(environment.copy);
  useAfterCopying(copying, box, environment.later, forget);
  const isCopied = copying?.isRefused === false;
  return (
    <div class="install">
      {/* Takes the focus, so that the keyboard can scroll to the end of the line. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls needs the keyboard. */}
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for fields, and this has none. */}
      <div class="command" role="group" aria-labelledby={namedBy} tabIndex={0} ref={box}>
        <code>{line}</code>
      </div>
      <button type="button" class="btn white" onClick={() => void press(line)}>
        {isCopied ? "Copied" : "Copy"}
      </button>
      {/* A button's new words are not read out by themselves. */}
      <span class="spoken" role="status">
        {isCopied && "Copied"}
      </span>
    </div>
  );
}

/** Takes "Copied" back after 2 seconds, or selects a line that has to be copied by hand. */
function useAfterCopying(
  copying: Copying,
  box: preact.RefObject<HTMLDivElement | null>,
  later: Environment["later"],
  forget: () => void,
) {
  // At once, not after the next paint, so that the 2 seconds start with the words.
  useLayoutEffect(() => {
    if (copying === null) return;
    if (!copying.isRefused) return later(2000, forget);
    if (box.current !== null) window.getSelection()?.selectAllChildren(box.current);
  }, [copying]);
}
