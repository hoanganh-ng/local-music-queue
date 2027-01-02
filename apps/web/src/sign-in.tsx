import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { isBuiltInBrowser } from "./built-in-browser.ts";
import { CopyLink } from "./copy-link.tsx";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";

export const elsewhereHeading = "Open this in your browser";

/** Whether to send the person to their own browser, until they say this one will do. */
export function useHeldBack(userAgent: string): [boolean, () => void] {
  const [isInsisted, setInsisted] = useState(false);
  return [!isInsisted && isBuiltInBrowser(userAgent), () => setInsisted(true)];
}

type Props = {
  returnPath: string;
  isHeldBack: boolean;
  insist: () => void;
  /** What to open in the other browser. */
  link: string;
  code?: string | undefined;
  copy: Environment["copy"];
};

/** A form, so that signing in is a real button that leaves the page and comes back to it. */
export function SignIn({ returnPath, isHeldBack, insist, link, code, copy }: Props) {
  const button = useFocusAfterInsisting(isHeldBack);
  if (isHeldBack) {
    return (
      <div class="elsewhere">
        <p class="lead">
          Google does not allow signing in from inside a chat app. Copy the link and open it in the
          browser you normally use.
        </p>
        <CopyLink link={link} copy={copy} />
        {code !== undefined && (
          <p class="small">
            Or type the address and enter the code <b>{code}</b>.
          </p>
        )}
        <button type="button" class="btn plain" onClick={insist}>
          Sign in here anyway
        </button>
      </div>
    );
  }
  return (
    <>
      <form action="/auth/google/start">
        <input type="hidden" name="return" value={returnPath} />
        <button type="submit" class="btn white" ref={button}>
          <Icon name="google" />
          Continue with Google
        </button>
      </form>
      <p class="small">
        We keep your name and picture so people can see who added a song. They are deleted with the
        room, at most 30 days after it was last used. We do not keep your email.
      </p>
    </>
  );
}

/** The button that was pressed is gone, so the one it brought takes its focus. */
function useFocusAfterInsisting(isHeldBack: boolean) {
  const button = useRef<HTMLButtonElement>(null);
  const wasHeldBack = useRef(isHeldBack);
  useLayoutEffect(() => {
    if (wasHeldBack.current && !isHeldBack) button.current?.focus();
    wasHeldBack.current = isHeldBack;
  }, [isHeldBack]);
  return button;
}
