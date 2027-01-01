import { useLayoutEffect, useRef } from "preact/hooks";

type Held = { button: Element; isRinged: boolean; kind: string; key: string; place: number };

/** A keyboard user is followed to where the focus goes. After a tap the page stays put. */
const isRinged = (held: Element) => held.matches(":focus-visible");

/**
 * Keeps the keyboard's focus in the list while rows move and go. A browser drops the focus of an
 * element that is moved or removed, without a word. Rows need a `data-key`, their buttons a
 * `data-kind`. Without a row to go to, it is the section's heading, or `lastResort` without one.
 */
export function useKeptFocus(lastResort: preact.RefObject<HTMLElement | null>) {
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
    const heading = section.current?.querySelector("h2") ?? lastResort.current;
    const target = near.map(button).find(Boolean) ?? heading;
    if (target !== document.activeElement) target?.focus({ preventScroll: !held.isRinged });
  });

  return section;
}

function heldIn(section: HTMLElement | null): Held | null {
  const button = document.activeElement;
  const row = button?.closest("li");
  const kind = button?.getAttribute("data-kind");
  if (!section || !button || !row || !kind || !section.contains(row)) return null;
  const place = [...(row.parentElement?.children ?? [])].indexOf(row);
  const key = row.getAttribute("data-key") ?? "";
  return { button, isRinged: isRinged(button), kind, key, place };
}

/**
 * The same for the music side, where controls go when a vote or a song starts or ends. The focus
 * goes to the person's own side of a vote that has just opened, else to the heading.
 */
export function useMusicFocus(apart: preact.RefObject<HTMLElement | null>) {
  const side = useRef<HTMLElement>(null);
  // A phone's running vote stands apart from the rest of the side.
  const areas = () => [side.current, apart.current];
  // Read while drawing, when the control is still there.
  const active = document.activeElement;
  const held = active && areas().some((area) => area?.contains(active)) ? active : null;
  const preventScroll = held !== null && !isRinged(held);

  useLayoutEffect(() => {
    const now = document.activeElement;
    // A focus that something else has taken meanwhile is left there.
    if (held === null || held.isConnected || (now && now !== document.body && now !== held)) return;
    const pressed = areas().map((area) =>
      area?.querySelector<HTMLElement>('[aria-pressed="true"]'),
    );
    const own = pressed.find(Boolean);
    const target = own ?? side.current?.querySelector<HTMLElement>("h1");
    target?.focus({ preventScroll });
  });

  return side;
}
