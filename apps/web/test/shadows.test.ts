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
  const found = css
    .replace(comments, "")
    .matchAll(/(?:box-shadow|text-shadow|drop-shadow|--shadow-[a-z]+)\s*[:(]([^;}]*)/gi);
  return [...found]
    .map(([, value = ""]) => value.trim())
    .filter((value) => value !== "none" && !ring.test(value) && !height.test(value));
}

test("every shadow is one of the three heights", () => {
  // The theme sets the three, which the next test reads. Nothing else may set them again.
  const all = Object.entries(sheets).map(([file, css]) =>
    file.endsWith("/theme.css")
      ? css.replace(/--shadow-(?:card|menu|dialog): 0 \d+px \d+px light-dark[^;]*;/g, "")
      : css,
  );
  expect(all.flatMap(otherShadows)).toEqual([]);
  expect(
    Object.values(sheets)
      .join("")
      .match(/--shadow-[a-z]+:/g),
  ).toHaveLength(heights.length);
  expect(otherShadows("a { text-shadow: 0 1px 2px #000; }")).toHaveLength(1);
  expect(otherShadows("a { --shadow-card: 0 -4px 8px #000; }")).toHaveLength(1);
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
