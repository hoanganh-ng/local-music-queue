// About the time within which a system takes two clicks for one double click.
const quickMs = 500;
// Less than the way from one button to the next.
const nearPx = 40;
// One for the whole page: after a press the rows move, or a vote opens, and the second click of a
// quick pair lands in the same place on another button.
let last = { at: Number.NEGATIVE_INFINITY, x: 0, y: 0 };

/**
 * One press of a person is one action. A button that acts on what is now under it must not take the
 * second click of a quick pair, or a held key, as another one.
 */
export function onePress(press: () => void) {
  return {
    onClick: (e: MouseEvent) => {
      // A key press counts 0, and each of several in a row is meant.
      if (e.detail === 0) return press();
      // A mouse counts the clicks of a quick series, but a touch screen may count every tap as the
      // first. Ignored clicks move the time on too, so that a fast series stays one press.
      const isNear = Math.hypot(e.clientX - last.x, e.clientY - last.y) < nearPx;
      const isQuick = isNear && e.timeStamp - last.at < quickMs;
      last = { at: e.timeStamp, x: e.clientX, y: e.clientY };
      if (e.detail === 1 && !isQuick) press();
    },
    // Tab is left alone, so a held Tab still moves on.
    onKeyDown: (e: KeyboardEvent) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    },
  };
}
