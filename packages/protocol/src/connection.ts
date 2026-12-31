import { type GenericSchema, type InferOutput, safeParse } from "valibot";

export const PLAYER_VERSION = 1;
export const PLAYER_VERSION_HEADER = "x-player-version";
export const KEEP_ALIVE = {
  ask: "ping",
  answer: "pong",
  everyMs: 60_000,
  lostAfterMs: 10_000,
} as const;
export const CLOSED = {
  sessionOver: 4001,
  notAMember: 4003,
  roomEnded: 4004,
  outdated: 4005,
  replaced: 4009,
  badMessage: 4010,
} as const;

export function reconnectDelay(attempt: number, random: number): number {
  const firstDelay = 1_000;
  const ceiling = Math.min(30_000, firstDelay * 2 ** Math.max(0, attempt || 0));
  const floor = Math.max(firstDelay, ceiling / 2);
  const fraction = Math.min(1, Math.max(0, random || 0));
  return floor + (ceiling - floor) * fraction;
}

export function parseMessage<S extends GenericSchema>(
  schema: S,
  text: string,
): InferOutput<S> | null {
  try {
    const input: unknown = JSON.parse(text);
    const result = safeParse(schema, input, { abortEarly: true });
    return result.success ? result.output : null;
  } catch {
    return null;
  }
}
