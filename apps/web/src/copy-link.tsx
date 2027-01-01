import type { Environment } from "./environment.ts";
import { useCopy } from "./use-copy.ts";

/** Copies a link, or shows it to be selected by hand where the browser refuses. */
export function CopyLink({ link, copy }: { link: string; copy: Environment["copy"] }) {
  const { copying, press } = useCopy(copy);
  return (
    <div class="copy-link">
      {/* White with an edge, which shows on a dark panel and on a light one. */}
      <button type="button" class="btn white" onClick={() => void press(link)}>
        Copy link
      </button>
      <p role="status">
        {copying?.isRefused === false && "Link copied."}
        {copying?.isRefused && (
          <>
            Copy this link: <span class="link">{link}</span>
          </>
        )}
      </p>
    </div>
  );
}
