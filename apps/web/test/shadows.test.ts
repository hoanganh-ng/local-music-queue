import { expect, test } from "vitest";

const sheets: Record<string, string> = import.meta.glob("../src/style/**/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

const comments = /\/\*[\s\S]*?\*\//g;
const heights = ["card", "menu", "dialog"];
/** A ring or an outline: it has no offset and no blur, and may lie inside. */
const ring = /^(?:inset )?0 0 0 \d+px var\(--[a-z-]+\)$/;
const height = /^var\(--shadow-(?:card|menu|dialog)\)$/;

function otherShadows(css: string): string[] {
  const found = css.replace(comments, "").matchAll(/(?:box-shadow|drop-shadow)\s*[:(]([^;}]*)/gi);
  return [...found]
    .map(([, value = ""]) => value.trim())
    .filter((value) => value !== "none" && !ring.test(value) && !height.test(value));
}

test("every shadow is one of the three heights", () => {
  expect(Object.values(sheets).flatMap(otherShadows)).toEqual([]);
  expect(otherShadows("a { box-shadow: 0 2px 14px var(--shade); }")).toHaveLength(1);
  expect(otherShadows("a { box-shadow: 0 0 9px 4px var(--side) }")).toHaveLength(1);
  expect(otherShadows("a { filter: drop-shadow(0 4px 8px #000); }")).toHaveLength(1);
});

test("one light: a shadow falls straight down, and blurs twice as far as it falls", () => {
  const theme = sheets["../src/style/theme.css"] ?? "";
  const falls = heights.map((name) => {
    const [, fall, blur] =
      new RegExp(`--shadow-${name}:\\s*0 (\\d+)px (\\d+)px light-dark\\(`).exec(theme) ?? [];
    expect(Number(blur)).toBe(2 * Number(fall));
    return Number(fall);
  });
  expect(falls).toEqual([4, 12, 24]);
});
