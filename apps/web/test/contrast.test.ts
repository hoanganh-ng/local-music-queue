import { expect, test } from "vitest";
import theme from "../src/style/theme.css?raw";

/** Red, green and blue from 0 to 1, as a screen gets them. */
type Rgb = readonly [number, number, number];
type Mode = "light" | "dark";

const encoded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const clipped = (v: number) => Math.min(1, Math.max(0, v));

function fromOklch(lightness: number, chroma: number, hue: number): Rgb {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const screen = (v: number) => encoded(clipped(v));
  return [
    screen(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    screen(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    screen(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

function fromHex(text: string): Rgb {
  const digits = text.slice(1);
  const long = digits.length === 3 ? [...digits].map((each) => each + each).join("") : digits;
  const channel = (at: number) => Number.parseInt(long.slice(at, at + 2), 16) / 255;
  return [channel(0), channel(2), channel(4)];
}

/** Reads the light or the dark half of one `light-dark(…)` colour of the theme. */
function colour(name: string, mode: Mode, hue: number, strength: number): Rgb {
  const value = new RegExp(`--${name}:\\s*light-dark\\(([\\s\\S]*?)\\);`).exec(theme)?.[1];
  if (value === undefined) throw new Error(`No colour --${name}`);
  let depth = 0;
  let comma = -1;
  for (let at = 0; at < value.length && comma < 0; at++) {
    if (value[at] === "(") depth++;
    if (value[at] === ")") depth--;
    if (value[at] === "," && depth === 0) comma = at;
  }
  const half = (mode === "light" ? value.slice(0, comma) : value.slice(comma + 1)).trim();
  if (half.startsWith("#")) return fromHex(half);
  const oklch =
    /^oklch\(\s*([\d.]+)\s+(calc\(.*\)|var\(--c\)|[\d.]+)\s+(calc\(.*\)|var\(--h\)|[\d.]+)\s*\)$/.exec(
      half,
    );
  if (oklch === null) throw new Error(`Cannot read --${name}: ${half}`);
  const [, lightness = "", chroma = "", turn = ""] = oklch;
  const [, times, more = "0"] =
    /^calc\(var\(--c\) \* ([\d.]+)(?: \+ ([\d.]+))?\)$/.exec(chroma) ?? [];
  let amount = Number(chroma);
  if (chroma === "var(--c)") amount = strength;
  else if (times !== undefined) amount = strength * Number(times) + Number(more);
  if (Number.isNaN(amount)) throw new Error(`Cannot read --${name}: ${half}`);
  const offset = /^calc\(var\(--h\) \+ ([\d.]+)\)$/.exec(turn)?.[1];
  let angle = turn === "var(--h)" ? hue : Number(turn);
  if (offset !== undefined) angle = hue + Number(offset);
  if (Number.isNaN(angle)) throw new Error(`Cannot read --${name}: ${half}`);
  return fromOklch(Number(lightness), amount, angle);
}

const luminance = ([r, g, b]: Rgb) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

function ratio(one: Rgb, other: Rgb): number {
  const [low = 0, high = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

/** The blurred picture behind the current song, at its brightest: white, dimmed by `.haze`. */
function hazed([r, g, b]: Rgb): Rgb {
  const over = (under: number) => 0.62 * (128 / 255) + 0.38 * under;
  return [over(r), over(g), over(b)];
}

type Pair = readonly [name: string, front: Rgb, back: Rgb, least: number];

function pairs(mode: Mode, hue: number, strength: number): Pair[] {
  const of = (name: string) => colour(name, mode, hue, strength);
  const onPage = ["bg", "card", "next", "raised"];
  const text = ["ink", "soft"].flatMap((front) =>
    onPage.map((back): Pair => [`${front} on ${back}`, of(front), of(back), 4.5]),
  );
  const edges = ["bg", "field", "raised"].map(
    (back): Pair => [`edge on ${back}`, of("edge"), of(back), 3],
  );
  const pale = fromHex("#f5f2f7");
  return [
    ...text,
    ...edges,
    // The switch when it is on has no edge, only its filled track.
    ["act on bg", of("act"), of("bg"), 3],
    ["on on act", of("on"), of("act"), 4.5],
    ["white on side", fromHex("#ffffff"), of("side"), 4.5],
    ["pale on side", pale, of("side"), 4.5],
    ["pale on hazed side", pale, hazed(of("side")), 4.5],
    ["bad on card", of("bad"), of("card"), 4.5],
    // The white field of the dark side is the same in light and dark, and so is what is on it.
    ["button on the white field", of("on-white-act"), of("white-field-act"), 4.5],
    ["hint on the white field", of("white-field-hint"), of("white-field"), 4.5],
    ["ring around the white field", of("white-field-focus"), of("side"), 3],
  ];
}

test("text and edges stay readable for every song", () => {
  const worst = new Map<string, string>();
  const lowest = new Map<string, number>();
  for (const mode of ["light", "dark"] as const) {
    for (const strength of [0, 0.04, 0.07, 0.11]) {
      for (let hue = 0; hue < 360; hue++) {
        for (const [name, front, back, least] of pairs(mode, hue, strength)) {
          const found = ratio(front, back);
          const key = `${mode}: ${name}`;
          if (found >= least || found >= (lowest.get(key) ?? Number.POSITIVE_INFINITY)) continue;
          lowest.set(key, found);
          worst.set(key, `${found.toFixed(2)} of ${least} at hue ${hue}, strength ${strength}`);
        }
      }
    }
  }
  expect(Object.fromEntries(worst)).toEqual({});
});

test("the vote's two blocks are readable in every colour", () => {
  const failures: string[] = [];
  for (const mode of ["light", "dark"] as const) {
    for (const strength of [0, 0.04, 0.07, 0.11]) {
      for (let hue = 0; hue < 360; hue++) {
        const of = (name: string) => colour(name, mode, hue, strength);
        for (const block of ["vote-skip", "vote-keep"]) {
          // The icon and the count, and the tick on its own dark round.
          const found = ratio(of("vote-ink"), of(block));
          if (found < 4.5) failures.push(`${mode} ${block} ${hue} ${strength}: ${found}`);
        }
        if (ratio(of("white-field"), of("vote-ink")) < 4.5) failures.push(`tick ${mode} ${hue}`);
      }
    }
  }
  expect(failures.slice(0, 5)).toEqual([]);
});

const plain = (name: string) => {
  const value = new RegExp(`--${name}:\\s*([\\d.]+);`).exec(theme)?.[1];
  if (value === undefined) throw new Error(`No value --${name}`);
  return Number(value);
};

test("bubbles, the lines between them and the circles are readable in every colour", () => {
  const failures: string[] = [];
  const check = (name: string, front: Rgb, back: Rgb) => {
    const found = ratio(front, back);
    if (found < 4.5) failures.push(`${name}: ${found.toFixed(2)}`);
  };
  for (const mode of ["light", "dark"] as const) {
    for (const strength of [0, 0.04, 0.07, 0.11]) {
      for (let hue = 0; hue < 360; hue++) {
        const of = (name: string) => colour(name, mode, hue, strength);
        const where = `${mode} ${hue} ${strength}`;
        check(`another's bubble, ${where}`, of("ink"), of("bg"));
        check(`own bubble, ${where}`, of("on"), of("act"));
        // The plain lines, the times and the names stand on the chat itself.
        check(`between the bubbles, ${where}`, of("soft"), of("card"));
      }
    }
  }
  // A circle's colour comes from the name, which can give any hue.
  for (let hue = 0; hue < 360; hue++) {
    const face = fromOklch(plain("face-lightness"), plain("face-strength"), hue);
    check(`circle ${hue}`, colour("white-field", "light", 0, 0), face);
  }
  expect(failures.slice(0, 5)).toEqual([]);
});
