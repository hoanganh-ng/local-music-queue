import { useLayoutEffect, useRef } from "preact/hooks";

const motion = { duration: 350, easing: "cubic-bezier(.3,1.3,.5,1)" };

/** Songs slide to their new place and new ones pop in. Each card needs a `data-key`. */
export function useSlide() {
  const list = useRef<HTMLOListElement>(null);
  // Null until the first draw, when nothing is new to the person.
  const places = useRef<Map<string, number> | null>(null);

  useLayoutEffect(() => {
    const cards = [...(list.current?.children ?? [])] as HTMLElement[];
    // Places within the list, which scrolling and a warning above do not change.
    const now = new Map(cards.map((card) => [card.getAttribute("data-key") ?? "", card.offsetTop]));
    const before = places.current;
    places.current = now;
    if (before === null || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const card of cards) {
      const was = before.get(card.getAttribute("data-key") ?? "");
      if (was === card.offsetTop) continue;
      const from =
        was === undefined
          ? { transform: "scale(0.9)", opacity: 0 }
          : { transform: `translateY(${was - card.offsetTop}px)` };
      card.animate([from, { transform: "none", opacity: 1 }], motion);
    }
  });

  return list;
}
