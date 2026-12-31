import { expect, test } from "vitest";
import { crowd, follow, type Plan, party, type Step } from "../probe/schedule.ts";

async function played(plan: Plan): Promise<{ steps: Step[]; late: number; endedAt: number }> {
  let now = 1_000;
  const start = now;
  const steps: Step[] = [];
  let late = 0;
  const clock = {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
    },
  };
  await follow(plan, clock, (step) => {
    steps.push(step);
    late += Math.abs(now - start - step.at);
  });
  return { steps, late, endedAt: now - start };
}

test("the short party has 5 adds, 120 openings of which 20 are first ones, and 1 reconnect", async () => {
  const { steps, late, endedAt } = await played(party());
  const opens = steps.filter((step) => step.type === "open");
  expect(opens).toHaveLength(120);
  expect(opens.filter((step) => step.isFirst)).toHaveLength(20);
  expect(steps.filter((step) => step.type === "add")).toHaveLength(5);
  expect(steps.filter((step) => step.type === "player-reconnects")).toHaveLength(1);
  expect(late).toBe(0);
  expect(endedAt).toBe(30 * 60_000);
});

test("each guest of the short party opens the page every 5 minutes, first once", async () => {
  const { steps } = await played(party());
  for (let guest = 0; guest < 20; guest += 1) {
    const opens = steps.filter((step) => step.type === "open" && step.guest === guest);
    expect(opens.map((step) => step.type === "open" && step.isFirst)).toEqual([
      true,
      ...Array(5).fill(false),
    ]);
    opens.slice(1).forEach((step, index) => {
      expect(step.at - (opens[index]?.at ?? 0)).toBe(5 * 60_000);
    });
  }
});

test("the crowd is complete before the first song is added", async () => {
  const { steps, endedAt } = await played(crowd());
  const lastOpen = steps.findLastIndex((step) => step.type === "open");
  expect(lastOpen).toBe(49);
  expect(steps.slice(50).map((step) => step.type)).toEqual(["add", "add", "add"]);
  expect(endedAt).toBe(5 * 60_000);
});
