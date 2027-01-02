import { correction, generate } from "lean-qr";
import { NoteShapes } from "./logo.tsx";
import { discRadius, flowingPath, MARK } from "./qr-shape.ts";

/** The empty edge a camera needs to find the code. */
const EDGE = 4;

/** Drawn here, so that the text is never sent to a service to make a picture of it. */
export function QrCode({ text, label }: { text: string; label: string }) {
  // Enough spare information to be read although the disc covers its middle.
  const code = generate(text, { minCorrectionLevel: correction.Q });
  const across = code.size + 2 * EDGE;
  const middle = code.size / 2;
  const disc = discRadius(code.size);
  const far = code.size - MARK;
  return (
    <svg class="qr" role="img" aria-label={label} viewBox={`${-EDGE} ${-EDGE} ${across} ${across}`}>
      <path d={flowingPath(code.size, (x, y) => code.get(x, y))} />
      <CornerMark x={0} y={0} />
      <CornerMark x={far} y={0} />
      <CornerMark x={0} y={far} />
      <circle cx={middle} cy={middle} r={disc} />
      {/* As high as half the disc, in the note's own measures. */}
      <svg
        class="qr-note"
        aria-hidden="true"
        x={middle - disc / 2}
        y={middle - disc / 2}
        width={disc}
        height={disc}
        viewBox="-8 0 556 558"
        overflow="visible"
      >
        <NoteShapes />
      </svg>
    </svg>
  );
}

/** A ring one square thick around a filled square of three, both with round corners. */
function CornerMark({ x, y }: { x: number; y: number }) {
  return (
    <>
      <rect class="qr-ring" x={x + 0.5} y={y + 0.5} width={MARK - 1} height={MARK - 1} rx={2} />
      <rect x={x + 2} y={y + 2} width={3} height={3} rx={1} />
    </>
  );
}
