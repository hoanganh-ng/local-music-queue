import { expect, test } from "vitest";
import { personId, playId } from "../../src/domain/ids.ts";
import { SkipVote, skipsNeeded } from "../../src/domain/skip-vote.ts";
import { roundTrip, SECOND, T0 } from "./builders.ts";

function guest(index: number) {
  return personId(`guest-${index}`);
}

function voteOf(guestCount: number, skips: number, keeps: number): SkipVote {
  const vote = SkipVote.open({
    playId: playId("play-1"),
    openedBy: guest(0),
    guests: Array.from({ length: guestCount }, (_, index) => guest(index)),
    now: T0,
  });
  for (let index = 1; index < skips; index++) {
    vote.cast(guest(index), "skip", T0);
  }
  for (let index = skips; index < skips + keeps; index++) {
    vote.cast(guest(index), "keep", T0);
  }
  return vote;
}

test.each([
  [2, 2],
  [10, 2],
  [11, 3],
  [20, 4],
  [21, 5],
])("%i guests need %i skips", (guests, needed) => expect(skipsNeeded(guests)).toBe(needed));

test.each([
  [20, 4, 1, "skip"],
  [20, 4, 5, "keep"],
  [20, 3, 0, "keep"],
  [20, 4, 4, "keep"],
  [6, 1, 0, "keep"],
] as const)(
  "%i guests, %i skip, %i keep: %s when time runs out",
  (guests, skips, keeps, result) => {
    const vote = voteOf(guests, skips, keeps);
    expect(vote.result(T0 + 30 * SECOND - 1)).toBe("open");
    expect(vote.result(T0 + 30 * SECOND)).toBe(result);
  },
);

test("closes early once more than half of guests want to skip", () => {
  expect(voteOf(6, 3, 0).result(T0)).toBe("open");
  expect(voteOf(6, 4, 0).result(T0)).toBe("skip");
});

test("opening a vote counts as a skip", () =>
  expect(voteOf(5, 1, 0).totals).toEqual({ skip: 1, keep: 0 }));

test("a changed vote is counted once", () => {
  const v = voteOf(5, 1, 0);
  v.cast(guest(0), "keep", T0);
  expect(v.totals).toEqual({ skip: 0, keep: 1 });
});

test("guests arriving during the vote raise the count, once each", () => {
  const v = voteOf(5, 2, 0);
  v.countGuest(guest(8), T0);
  v.countGuest(guest(8), T0);
  expect(v.toSnapshot().guests).toHaveLength(6);
  v.cast(guest(2), "skip", T0);
  expect(v.result(T0)).toBe("open");
  v.cast(guest(3), "skip", T0);
  expect(v.result(T0)).toBe("skip");
});

test("a voter not yet counted raises the count once", () => {
  const v = voteOf(5, 1, 0);
  v.cast(guest(9), "skip", T0);
  v.cast(guest(9), "keep", T0);
  expect(v.toSnapshot().guests).toHaveLength(6);
  expect(v.totals).toEqual({ skip: 1, keep: 1 });
});

test("a decided vote never reopens", () => {
  const v = voteOf(5, 3, 0);
  v.countGuest(guest(8), T0);
  expect(v.cast(guest(0), "keep", T0)).toEqual({ ok: false, reason: "vote-closed" });
  expect(v.result(T0)).toBe("skip");
  expect(v.totals).toEqual({ skip: 3, keep: 0 });
});

test("a guest arriving after time ran out does not change the result", () => {
  const v = voteOf(10, 2, 0);
  v.countGuest(guest(11), T0 + 30 * SECOND);
  expect(v.result(T0 + 30 * SECOND)).toBe("skip");
});

test("a vote survives being saved and restored", () => {
  const v = voteOf(5, 2, 1);
  expect(SkipVote.restore(roundTrip(v.toSnapshot())).toSnapshot()).toEqual(v.toSnapshot());
});

test("takes no votes after time runs out", () =>
  expect(voteOf(5, 1, 0).cast(guest(1), "skip", T0 + 30 * SECOND)).toEqual({
    ok: false,
    reason: "vote-closed",
  }));
