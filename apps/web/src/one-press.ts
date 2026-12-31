// About the time within which a system takes two clicks for one double click.
const quickMs = 500;
// One for the whole page: after a press the rows move, or a vote opens, and the second click of a
// quick pair lands on another button.
let clickedAt = Number.NEGATIVE_INFINITY;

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
      const isQuick = e.detail > 1 || e.timeStamp - clickedAt < quickMs;
      clickedAt = e.timeStamp;
      if (!isQuick) press();
    },
    // Tab is left alone, so a held Tab still moves on.
    onKeyDown: (e: KeyboardEvent) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    },
  };
}
