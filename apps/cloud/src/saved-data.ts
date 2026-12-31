export type Check<T> = (value: unknown) => value is T;

export function readSaved<T>(text: unknown, check: Check<T>, label: string): T {
  try {
    if (typeof text === "string") {
      const value: unknown = JSON.parse(text);
      if (check(value)) return value;
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new Error(`Invalid saved ${label}`);
}

export function selectIfPresent<T>(table: "room" | "log" | "registry", select: () => T[]): T[] {
  try {
    return select();
  } catch (error) {
    // Absent records have no tables until the first save.
    if (error instanceof Error && error.message.startsWith(`no such table: ${table}:`)) return [];
    throw error;
  }
}

export function shape<T extends object>(fields: { [K in keyof T]-?: Check<T[K]> }): Check<T> {
  const entries = Object.entries<Check<unknown>>(fields);
  return (value): value is T =>
    isObject(value) && entries.every(([key, check]) => check(value[key]));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function arrayOf<T>(check: Check<T>): Check<readonly T[]> {
  return (value): value is readonly T[] => Array.isArray(value) && value.every(check);
}

export function pairOf<A, B>(first: Check<A>, second: Check<B>): Check<readonly [A, B]> {
  return (value): value is readonly [A, B] =>
    Array.isArray(value) && value.length === 2 && first(value[0]) && second(value[1]);
}

export function nullable<T>(check: Check<T>): Check<T | null> {
  return (value): value is T | null => value === null || check(value);
}

export function optional<T>(check: Check<T>): Check<T | undefined> {
  return (value): value is T | undefined => value === undefined || check(value);
}

export function oneOf<T extends string>(...choices: T[]): Check<T> {
  return (value): value is T => choices.some((choice) => choice === value);
}

export function either<A, B>(first: Check<A>, second: Check<B>): Check<A | B> {
  return (value): value is A | B => first(value) || second(value);
}

export function isText(value: unknown): value is string {
  return typeof value === "string";
}

export function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

// Core IDs are opaque strings. Their brands distinguish where each one is used.
export function isId<T extends string>(value: unknown): value is T {
  return isText(value);
}
