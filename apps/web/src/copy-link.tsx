import type { Environment } from "./environment.ts";
import { useCopy } from "./use-copy.ts";

type Props = {
  link: string;
  copy: Environment["copy"];
  /** White where it stands alone on a panel, main where it is a window's answer. */
  look?: "white" | "main";
};

/** Copies a link, or shows it to be selected by hand where the browser refuses. */
export function CopyLink({ link, copy, look = "white" }: Props) {
  const { copying, press } = useCopy(copy);
  return (
    <div class="copy-link">
      {/* White has an edge, which shows on a dark panel and on a light one. */}
      <button type="button" class={`btn ${look}`} onClick={() => void press(link)}>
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
