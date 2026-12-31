import { useState } from "preact/hooks";
import type { Environment } from "./environment.ts";

/** Copies a link, or shows it to be selected by hand where the browser refuses. */
export function CopyLink({ link, copy }: { link: string; copy: Environment["copy"] }) {
  const [shown, setShown] = useState<"copied" | "link" | null>(null);
  const onClick = () =>
    copy(link).then(
      () => setShown("copied"),
      () => setShown("link"),
    );
  return (
    <div class="copy-link">
      {/* Google's button look, because its edge shows on a dark panel and on a light one. */}
      <button type="button" class="btn google" onClick={onClick}>
        Copy link
      </button>
      <p role="status">
        {shown === "copied" && "Link copied."}
        {shown === "link" && (
          <>
            Copy this link: <span class="link">{link}</span>
          </>
        )}
      </p>
    </div>
  );
}
