/** The disc in the middle and the clear space around it, in squares of a code 37 across. */
const DISC = 4.4;
const CLEAR = 5.2;
const DRAWN_FOR = 37;
/** How many squares a corner mark is across. */
export const MARK = 7;

export const discRadius = (size: number): number => (DISC * size) / DRAWN_FOR;

type IsDark = (x: number, y: number) => boolean;

/**
 * One outline for each dark square, round where it has no neighbour, so that neighbours flow
 * together. The corner marks and what the disc covers are left out: the page draws those itself.
 */
export function flowingPath(size: number, isDark: IsDark): string {
  const isDrawn: IsDark = (x, y) =>
    x >= 0 && y >= 0 && x < size && y < size && !isTaken(size, x, y) && isDark(x, y);
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (isDrawn(x, y)) path += outline(x, y, isDrawn);
    }
  }
  return path;
}

function isTaken(size: number, x: number, y: number): boolean {
  const isInMark =
    (x < MARK && y < MARK) || (x >= size - MARK && y < MARK) || (x < MARK && y >= size - MARK);
  const fromMiddle = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
  return isInMark || fromMiddle < (CLEAR * size) / DRAWN_FOR;
}

function outline(x: number, y: number, isDrawn: IsDark): string {
  const up = isDrawn(x, y - 1);
  const down = isDrawn(x, y + 1);
  const left = isDrawn(x - 1, y);
  const right = isDrawn(x + 1, y);
  const topLeft = up || left ? 0 : 0.5;
  const topRight = up || right ? 0 : 0.5;
  const bottomRight = down || right ? 0 : 0.5;
  const bottomLeft = down || left ? 0 : 0.5;
  const turn = (radius: number, toX: number, toY: number) =>
    radius === 0 ? "" : `A${radius} ${radius} 0 0 1 ${toX} ${toY}`;
  return [
    `M${x + topLeft} ${y}H${x + 1 - topRight}${turn(topRight, x + 1, y + topRight)}`,
    `V${y + 1 - bottomRight}${turn(bottomRight, x + 1 - bottomRight, y + 1)}`,
    `H${x + bottomLeft}${turn(bottomLeft, x, y + 1 - bottomLeft)}`,
    `V${y + topLeft}${turn(topLeft, x + topLeft, y)}Z`,
  ].join("");
}
