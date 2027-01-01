import type { LogLine } from "@lmq/protocol/log-line.ts";
import { expect, test } from "vitest";
import { ActivityLog } from "../src/activity-log.ts";

const line = (cursor: number): LogLine => ({
  cursor,
  at: cursor * 1000,
  event: { type: "player-lost" },
});
/** The lines from one cursor to another, oldest first. */
const run = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => line(from + at));
/** A list as the room answers it: newest first. */
const list = (from: number, to: number, hasOlder = from > 1, before: number | null = null) => ({
  type: "activity" as const,
  before,
  lines: run(from, to).toReversed(),
  hasOlder,
});
const cursors = (log: ActivityLog) => log.state.lines.map((each) => each.cursor);
const upTo = (from: number, to: number) => run(from, to).map((each) => each.cursor);

test("a line that arrives before the list is kept, and none is shown twice", () => {
  const log = new ActivityLog();
  log.add([line(11)]);
  log.add([line(12)]);
  log.hear(list(2, 11));
  expect(cursors(log)).toEqual(upTo(2, 12));
  log.add([line(12), line(13)]);
  expect(cursors(log)).toEqual(upTo(2, 13));
  expect(log.state.hasOlder).toBe(true);
  expect(log.listedUpTo).toBe(11);
});

test("after a lost connection the lists are joined, or the old one goes if lines are missing", () => {
  const joined = new ActivityLog();
  joined.hear(list(1, 10));
  joined.disconnected();
  joined.hear(list(11, 20));
  expect(cursors(joined)).toEqual(upTo(1, 20));
  // The oldest line is still the first one, so there is still nothing older.
  expect(joined.state.hasOlder).toBe(false);
  expect(joined.listedUpTo).toBe(10);

  const gapped = new ActivityLog();
  gapped.hear(list(1, 10));
  gapped.disconnected();
  // A live line of the new connection comes first, and is not what was missed.
  gapped.add([line(71)]);
  gapped.hear(list(21, 70));
  expect(cursors(gapped)).toEqual(upTo(21, 71));
  expect(gapped.state.hasOlder).toBe(true);

  const overlapping = new ActivityLog();
  overlapping.hear(list(5, 10));
  overlapping.hear(list(8, 12));
  expect(cursors(overlapping)).toEqual(upTo(5, 12));
});

test("older lines are added above, and a late answer about another place is ignored", () => {
  const log = new ActivityLog();
  log.hear(list(101, 150));
  expect(log.askOlder()).toBe(101);
  expect(log.state.isAsking).toBe(true);
  // Not sent again while unanswered.
  expect(log.askOlder()).toBeNull();
  log.hear(list(51, 100, true, 101));
  expect(cursors(log)).toEqual(upTo(51, 150));
  expect(log.state).toMatchObject({ hasOlder: true, isAsking: false });

  log.hear(list(51, 100, false, 101));
  expect(cursors(log)).toEqual(upTo(51, 150));
  expect(log.state.hasOlder).toBe(true);

  expect(log.askOlder()).toBe(51);
  log.disconnected();
  expect(log.state.isAsking).toBe(false);
  // Not before the next connection has listed the activity: its cloud may be older.
  expect(log.askOlder()).toBeNull();
  log.hear(list(101, 150));
  expect(log.askOlder()).toBe(51);
  log.hear(list(1, 50, false, 51));
  expect(cursors(log)).toEqual(upTo(1, 150));
  expect(log.state).toMatchObject({ hasOlder: false, isAsking: false });
  expect(log.askOlder()).toBeNull();
});

test("keeps the newest 500 lines", () => {
  const log = new ActivityLog();
  log.hear(list(101, 150));
  log.add(run(151, 599));
  expect(cursors(log)).toEqual(upTo(101, 599));
  expect(log.state.hasOlder).toBe(true);
  log.add([line(600), line(601)]);
  expect(cursors(log)).toEqual(upTo(102, 601));
  // The room keeps no more, so there is nothing to ask for.
  expect(log.askOlder()).toBeNull();
  log.clear();
  expect(log.state).toEqual({ lines: [], hasOlder: false, isAsking: false });
  expect(log.listedUpTo).toBeNull();
});
