import { beforeEach, expect, test } from "vitest";
import { type EpochMs, type PersonId, personId, playId } from "../../src/domain/ids.ts";
import { Voting } from "../../src/domain/voting.ts";
import { MINUTE, roundTrip, SECOND, T0 } from "./builders.ts";

const ana = personId("ana");
const ben = personId("ben");
const play1 = playId("play-1");
const play2 = playId("play-2");
let v: Voting;

beforeEach(() => {
  v = Voting.empty();
});

function open(openedBy: PersonId, now: EpochMs, id = play1) {
  return v.open({ playId: id, openedBy, guests: [ana, ben], now });
}

test("runs one vote at a time", () => {
  open(ana, T0);
  expect(open(ben, T0)).toEqual({ ok: false, reason: "vote-running" });
});

test("needs at least 2 guests", () =>
  expect(v.open({ playId: play1, openedBy: ana, guests: [ana], now: T0 })).toEqual({
    ok: false,
    reason: "too-few-guests",
  }));

test("a play that was kept cannot be voted on again", () => {
  open(ana, T0);
  expect(v.settle(T0 + 30 * SECOND)?.result).toBe("keep");
  expect(open(ben, T0 + MINUTE)).toEqual({ ok: false, reason: "already-kept" });
  expect(open(ben, T0 + MINUTE, play2).ok).toBe(true);
});

test("a guest opens at most one vote every 5 minutes, even if it was cancelled", () => {
  open(ana, T0);
  v.cancel();
  expect(open(ana, T0 + 5 * MINUTE - 1, play2)).toEqual({ ok: false, reason: "opened-recently" });
  expect(open(ana, T0 + 5 * MINUTE, play2).ok).toBe(true);
});
test("opening a vote forgets openings older than five minutes", () => {
  const cat = personId("cat");
  open(ana, T0);
  v.cancel();
  open(ben, T0 + MINUTE);
  v.cancel();
  const now = T0 + 5 * MINUTE + SECOND;

  expect(open(cat, now, play2).ok).toBe(true);
  expect(v.toSnapshot().openedAt).toEqual([
    [ben, T0 + MINUTE],
    [cat, now],
  ]);
});

test("settles nothing while a vote is open or none exists", () => {
  expect(v.settle(T0)).toBeNull();
  open(ana, T0);
  expect(v.settle(T0)).toBeNull();
});

test("survives being saved and restored", () => {
  open(ana, T0);
  expect(Voting.restore(roundTrip(v.toSnapshot())).toSnapshot()).toEqual(v.toSnapshot());
});

test("the totals of a kept play survive saving, and belong to that play only", () => {
  const cat = personId("cat");
  const dan = personId("dan");
  v.open({ playId: play1, openedBy: ana, guests: [ana, ben, cat, dan], now: T0 });
  v.current?.cast(ben, "keep", T0);
  v.current?.cast(cat, "keep", T0);
  v.current?.cast(dan, "keep", T0);
  expect(v.settle(T0 + 30 * SECOND)?.result).toBe("keep");
  expect(v.keptTotals(play1)).toEqual({ skip: 1, keep: 3 });
  const restored = Voting.restore(roundTrip(v.toSnapshot()));
  expect(restored.keptTotals(play1)).toEqual({ skip: 1, keep: 3 });
  expect(restored.keptTotals(play2)).toBeNull();
});

test("a vote saved before totals were kept still loads", () => {
  open(ana, T0);
  expect(v.settle(T0 + 30 * SECOND)?.result).toBe("keep");
  const { keptTotals: _, ...older } = v.toSnapshot();
  const restored = Voting.restore(older);
  expect(restored.keptTotals(play1)).toBeNull();
  expect(
    restored.open({ playId: play1, openedBy: ben, guests: [ana, ben], now: T0 + MINUTE }),
  ).toEqual({ ok: false, reason: "already-kept" });
});
