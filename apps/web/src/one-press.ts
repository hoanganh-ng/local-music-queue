/**
 * One press of a person is one action. A button that acts on what is now under it must not take the
 * second click of a quick pair, or a held key, as another one.
 */
export function onePress(press: () => void) {
  return {
    // A key press counts 0 and a single click 1.
    onClick: (e: MouseEvent) => {
      if (e.detail <= 1) press();
    },
    // Tab is left alone, so a held Tab still moves on.
    onKeyDown: (e: KeyboardEvent) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    },
  };
}
