import { playId } from "@lmq/core/domain/ids.ts";
import { expect, test } from "vitest";
import { ReportOutbox } from "../src/report-outbox.ts";
import { Clock } from "./clock.ts";

test("repeats the first unreceived report every 5 seconds, in order", () => {
  const clock = new Clock();
  const sent: unknown[] = [];
  const outbox = new ReportOutbox({
    send: (message) => {
      sent.push(message);
    },
    later: clock.later,
  });
  outbox.add({ type: "started", play: playId("A") });
  outbox.add({ type: "ended", play: playId("A") });
  expect(sent).toEqual([{ type: "started", report: 1, play: "A" }]);
  clock.advance(5_000);
  expect(sent).toEqual([
    { type: "started", report: 1, play: "A" },
    { type: "started", report: 1, play: "A" },
  ]);
  outbox.received(1);
  expect(sent.at(-1)).toEqual({ type: "ended", report: 2, play: "A" });
});

test("resends pending reports with their original numbers", () => {
  const clock = new Clock();
  const sent: unknown[] = [];
  const outbox = new ReportOutbox({
    send: (message) => {
      sent.push(message);
    },
    later: clock.later,
  });
  outbox.add({ type: "started", play: playId("A") });
  sent.length = 0;
  outbox.resend();
  expect(sent).toEqual([{ type: "started", report: 1, play: "A" }]);
});
