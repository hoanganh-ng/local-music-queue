import { useLayoutEffect, useRef } from "preact/hooks";

type Held = { button: Element; kind: string; key: string; place: number };

/**
 * Keeps the keyboard's focus in the list while rows move and go. A browser drops the focus of an
 * element that is moved or removed, without a word. Rows need a `data-key`, their buttons a
 * `data-kind`, and the section a heading that can take the focus.
 */
export function useKeptFocus() {
  const section = useRef<HTMLElement>(null);
  // Read while drawing, when the page still shows what the person last saw.
  const held = heldIn(section.current);

  useLayoutEffect(() => {
    const now = document.activeElement;
    // A focus that something else has taken meanwhile is left there.
    if (held === null || (now !== null && now !== document.body && now !== held.button)) return;
    const rows = [...(section.current?.querySelectorAll("li") ?? [])];
    const same = rows.find((row) => row.getAttribute("data-key") === held.key);
    const button = (row: Element | undefined) =>
      row?.querySelector<HTMLElement>(`[data-kind="${held.kind}"]`);
    // Else the nearest row with such a button: from the same place on, then back from there.
    const near = [same, ...rows.slice(held.place), ...rows.slice(0, held.place).reverse()];
    const target = near.map(button).find(Boolean) ?? section.current?.querySelector("h2");
    if (target !== document.activeElement) target?.focus();
  });

  return section;
}

function heldIn(section: HTMLElement | null): Held | null {
  const button = document.activeElement;
  const row = button?.closest("li");
  const kind = button?.getAttribute("data-kind");
  if (!section || !button || !row || !kind || !section.contains(row)) return null;
  const place = [...(row.parentElement?.children ?? [])].indexOf(row);
  return { button, kind, key: row.getAttribute("data-key") ?? "", place };
}
