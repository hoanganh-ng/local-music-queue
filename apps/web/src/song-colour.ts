/** Only the hue and the strength come from a picture. The style sheet fixes the lightness. */
export type SongColour = { readonly hue: number; readonly strength: number };

export const ownColour: SongColour = { hue: 195, strength: 0.07 };
export const strongestAllowed = 0.11;

const hueCount = 24;

/** The strongest colour of a picture, given as RGBA pixels, measured in OKLab. */
export function songColour(pixels: Uint8ClampedArray): SongColour {
  // Each bin adds up the strength of its pixels, and their two colour axes weighted by it.
  const bins = Array.from({ length: hueCount }, () => ({ weight: 0, a: 0, b: 0 }));
  for (let at = 0; at < pixels.length; at += 4) {
    const { a, b } = colourAxes(pixels[at] ?? 0, pixels[at + 1] ?? 0, pixels[at + 2] ?? 0);
    const chroma = Math.hypot(a, b);
    const bin = bins[Math.floor((Math.atan2(b, a) / Math.PI + 1) * 12) % hueCount];
    if (bin === undefined) continue;
    bin.weight += chroma;
    bin.a += a * chroma;
    bin.b += b * chroma;
  }
  const best = bins.reduce((one, other) => (other.weight > one.weight ? other : one));
  return {
    hue: ((Math.atan2(best.b, best.a) * 180) / Math.PI + 360) % 360,
    strength: Math.min(strongestAllowed, (best.weight / (pixels.length / 4)) * 5),
  };
}

/** The `a` and `b` of OKLab: green to red, and blue to yellow. */
function colourAxes(red: number, green: number, blue: number) {
  const r = linear(red);
  const g = linear(green);
  const bl = linear(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
  return {
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function linear(channel: number): number {
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
