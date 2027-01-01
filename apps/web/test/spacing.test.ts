import { expect, test } from "vitest";

const sheets = import.meta.glob("../src/style/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

const steps = ["4", "8", "12", "16", "24", "32", "48"];
const spacing = /^(row-|column-)?gap$|^(scroll-)?(margin|padding)(-[a-z]+)*$/;
const reason = /\/\*\s*Off the scale:(?:(?!\*\/)[\s\S])*\*\/\s*$/;
/** A comment, or a declaration with the text that stands before it. */
const parts = /\/\*[\s\S]*?\*\/|(?<![\w-])([a-z-]+)\s*:([^:;{}]*)(?=[;}])/g;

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
  return [...css.matchAll(parts)].flatMap((found) => {
    const [, property, value = ""] = found;
    if (property === undefined || !spacing.test(property)) return [];
    if (rest(value) === "" || reason.test(css.slice(0, found.index))) return [];
    const line = css.slice(0, found.index).split("\n").length;
    return [`${file}:${line} ${property}: ${value.trim()}`];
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
  expect(passes("a {\n  /* Off the scale: centres the drawing. */\n  padding: 11px;\n}")).toBe(
    true,
  );
  expect(passes("a {\n  /* Centres the drawing. */\n  padding: 11px;\n}")).toBe(false);
  expect(passes("a {\n  /* Off the scale: this one. */\n  gap: 7px;\n  margin: 7px;\n}")).toBe(
    false,
  );
});
