export type Version = string & { readonly brand: "Version" };

const SHAPE = /^\d{1,4}(\.\d{1,4}){2}$/;

export function parseVersion(text: string): Version | null {
  if (!SHAPE.test(text)) return null;
  return text as Version;
}

export function isNewer(a: Version, b: Version): boolean {
  const left = numbers(a);
  const right = numbers(b);
  for (let i = 0; i < 3; i++) {
    const one = left[i] ?? 0;
    const other = right[i] ?? 0;
    if (one !== other) return one > other;
  }
  return false;
}

function numbers(version: Version): number[] {
  return version.split(".").map((part) => Number(part));
}
