import { expect, test } from "vitest";

const sheets = import.meta.glob("../src/style/**/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

const steps = ["4", "8", "12", "16", "24", "32", "48"];
const spacing = /^(grid-)?(row-|column-)?gap$|^(scroll-)?(margin|padding)(-[a-z]+)*$/;
/** The comment right before a declaration, if it says why that one is off the scale. */
const reason = /\/\*\s*Off the scale:(?:(?!\*\/)[^a-z])*[a-z](?:(?!\*\/)[\s\S])*\*\/\s*$/i;
const comments = /\/\*[\s\S]*?\*\//g;
const declarations = /(?<![\w-])([a-z-]+)\s*:([^:;{}]*)(?=[;}])/gi;

/** What is left of a value once everything that is allowed in one is taken out. */
function rest(value: string): string {
  return value
    .replace(/var\(--gap-(?:4|8|12|16|24|32|48)\)/g, " ")
    .replace(/env\(safe-area-inset-[a-z]+(?:,\s*0px)?\)/g, " ")
    .replace(/\b(?:calc|min|max)\(/g, "(")
    .replace(/(?<![\w.-])(?:0(?:px)?|auto)(?![\w.%-])/g, " ")
    .replace(/\s[*/]\s*\d+(?![\w.%])|(?<![\w.-])-?\d+\s*[*]\s/g, " ")
    .replace(/[\s()+*/,-]/g, "");
}

/** Every gap, margin or padding of one sheet that is no step and gives no reason. */
function offTheScale(file: string, css: string): string[] {
  // Blanked and not cut out, so that every place keeps its line.
  const bare = css.replace(comments, (comment) => comment.replace(/[^\n]/g, " "));
  return [...bare.matchAll(declarations)].flatMap((found) => {
    const [, name = "", written = ""] = found;
    const property = name.toLowerCase();
    const value = written.trim();
    if (!spacing.test(property)) return [];
    if (rest(value.replace(/\s*!\s*important$/i, "")) === "") return [];
    if (reason.test(css.slice(0, found.index))) return [];
    const line = css.slice(0, found.index).split("\n").length;
    return [`${file}:${line} ${property}: ${value}`];
  });
}

test("every gap, margin and padding is a step of the scale", () => {
  expect(Object.keys(sheets).length).toBeGreaterThan(15);
  expect(Object.entries(sheets).flatMap(([file, css]) => offTheScale(file, css))).toEqual([]);
});

test("each step is as many pixels as its name says", () => {
  const theme = sheets["../src/style/theme.css"] ?? "";
  const named = [...theme.matchAll(/--gap-(\d+):\s*(\d+)px/g)].map((each) => [each[1], each[2]]);
  expect(named).toEqual(steps.map((step) => [step, step]));
});

test("a value passes only as steps, nothing or auto, or with its reason above it", () => {
  const passes = (css: string) => offTheScale("a.css", css).length === 0;
  expect(passes("a { margin: 0 auto var(--gap-8); }")).toBe(true);
  expect(passes("a { padding: 0 0 calc(var(--gap-8) + env(safe-area-inset-bottom, 0px)); }")).toBe(
    true,
  );
  expect(passes("a { margin-left: calc(-1 * var(--gap-24)) }")).toBe(true);
  expect(passes("a:hover { gap: 8px; }")).toBe(false);
  expect(passes("a { padding-inline: var(--gap-8) 14px; }")).toBe(false);
  expect(passes("a { row-gap: 0.5em }")).toBe(false);
  expect(passes("a { margin-top: 9vh; }")).toBe(false);
  expect(passes("a { padding-left: calc(64px + var(--gap-12)); }")).toBe(false);
  expect(passes("a { scroll-margin-block: var(--other); }")).toBe(false);
  expect(passes("a { grid-gap: 7px; }")).toBe(false);
  expect(passes("a { grid-row-gap: 7px; }")).toBe(false);
  expect(passes("a { grid-column-gap: 7px; }")).toBe(false);
  expect(passes("a { PADDING: 7px; }")).toBe(false);
  expect(passes("a { margin/**/: 7px; }")).toBe(false);
  expect(passes("a { gap:/* why: */7px; }")).toBe(false);
  expect(passes("a { gap: /* a step */ var(--gap-8); }")).toBe(true);
  expect(passes("a { gap: var(--gap-8) !important; }")).toBe(true);
  expect(passes("a { gap: 7px !important; }")).toBe(false);
  expect(passes("a {\n  /* Off the scale: */\n  gap: 7px;\n}")).toBe(false);
  expect(passes("a {\n  /* Off the scale:   \n  */\n  gap: 7px;\n}")).toBe(false);
  expect(passes("a {\n  /* Off the scale: centres the drawing. */\n  padding: 11px;\n}")).toBe(
    true,
  );
  expect(passes("a {\n  /* Centres the drawing. */\n  padding: 11px;\n}")).toBe(false);
  expect(passes("a {\n  /* Off the scale: this one. */\n  gap: 7px;\n  margin: 7px;\n}")).toBe(
    false,
  );
});
