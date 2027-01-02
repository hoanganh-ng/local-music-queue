import { correction, generate } from "lean-qr";
import { toSvgPath } from "lean-qr/extras/svg";

/** The empty edge a camera needs to find the code, and the size of a square where there is room. */
const EDGE = 4;
const SQUARE = 8;

/** Drawn here, so that the text is never sent to a service to make a picture of it. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const squares = generate(text, { minCorrectionLevel: correction.M });
  const across = squares.size + 2 * EDGE;
  return (
    <svg
      class="qr"
      role="img"
      aria-label={label}
      viewBox={`${-EDGE} ${-EDGE} ${across} ${across}`}
      style={{ "--full": `${across * SQUARE}px` }}
    >
      <path d={toSvgPath(squares)} />
    </svg>
  );
}
