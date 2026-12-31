export type Step =
  | {
      readonly at: number;
      readonly type: "open";
      readonly guest: number;
      readonly isFirst: boolean;
    }
  | { readonly at: number; readonly type: "add"; readonly guest: number }
  | { readonly at: number; readonly type: "player-reconnects" };

export type Plan = {
  readonly guests: number;
  readonly lengthMs: number;
  readonly songMs: number;
  readonly steps: readonly Step[];
};

const MINUTE = 60_000;

/** One tenth of the party in section 9 of the room design, with what round 1 can do. */
export function party(): Plan {
  const guests = 20;
  return plan(guests, 30 * MINUTE, 4 * MINUTE, [
    ...openings(guests, 5 * MINUTE, 6),
    ...adds(5, 3 * MINUTE + 30_000, 5 * MINUTE),
    { at: 15 * MINUTE + 15_000, type: "player-reconnects" },
  ]);
}

/** Everybody opens the page once and keeps it open, so that each song added reaches 50 pages. */
export function crowd(): Plan {
  const guests = 50;
  return plan(guests, 5 * MINUTE, 4 * MINUTE, [
    ...openings(guests, MINUTE, 1),
    ...adds(3, MINUTE + 30_000, MINUTE),
  ]);
}

/** Calls each step when it is due, and returns when the plan's time is over. */
export async function follow(
  plan: Plan,
  clock: { now: () => number; sleep: (ms: number) => Promise<void> },
  act: (step: Step) => void,
): Promise<void> {
  const start = clock.now();
  for (const step of plan.steps) {
    await clock.sleep(Math.max(0, start + step.at - clock.now()));
    act(step);
  }
  await clock.sleep(Math.max(0, start + plan.lengthMs - clock.now()));
}

function plan(guests: number, lengthMs: number, songMs: number, steps: Step[]): Plan {
  return { guests, lengthMs, songMs, steps: steps.sort((a, b) => a.at - b.at) };
}

function openings(guests: number, everyMs: number, times: number): Step[] {
  return Array.from({ length: guests * times }, (_, index) => ({
    at: (index * everyMs) / guests,
    type: "open",
    guest: index % guests,
    isFirst: index < guests,
  }));
}

function adds(count: number, firstAt: number, everyMs: number): Step[] {
  return Array.from({ length: count }, (_, index) => ({
    at: firstAt + index * everyMs,
    type: "add",
    guest: index,
  }));
}
