import { beforeEach, expect, test } from "vitest";
import { personId } from "../../src/domain/ids.ts";
import { Members, type Profile } from "../../src/domain/members.ts";
import { HOUR, roundTrip, SECOND, T0 } from "./builders.ts";

const ben: Profile = { id: personId("ben"), name: "Ben", picture: null };
const owner: Profile = { id: personId("owner"), name: "Owner", picture: null };
let m: Members;

beforeEach(() => {
  m = Members.of(owner.id);
});

test("someone who returns is the same person, with their current name", () => {
  m.arrive({ ...ben, name: "Ben" }, T0);
  m.leave(ben.id, T0);
  expect(m.arrive({ ...ben, name: "Benny" }, T0 + HOUR)).toEqual({ isFirstTime: false });
  expect(m.all).toHaveLength(1);
  expect(m.all[0]?.name).toBe("Benny");
});
test("a guest who left counts as seen for one hour", () => {
  m.arrive(ben, T0);
  m.leave(ben.id, T0);
  expect(m.guestsSeen(T0 + HOUR)).toEqual([ben.id]);
  expect(m.guestsSeen(T0 + HOUR + 1)).toEqual([]);
});
test("leaving marks a guest away and starts their one-hour seen window", () => {
  m.arrive(ben, T0);
  const leftAt = T0 + 10 * SECOND;
  m.leave(ben.id, leftAt);

  expect(m.all).toMatchObject([{ id: ben.id, isHere: false }]);
  expect(m.guestsSeen(leftAt + HOUR - 1)).toEqual([ben.id]);
  expect(m.guestsSeen(leftAt + HOUR + 1)).toEqual([]);
});
test("a repeated report that someone left does not extend their hour", () => {
  m.arrive(ben, T0);
  m.leave(ben.id, T0);
  m.leave(ben.id, T0 + HOUR);
  expect(m.guestsSeen(T0 + HOUR + 1)).toEqual([]);
});
test("a guest who is still here counts however long ago they arrived", () => {
  m.arrive(ben, T0);
  expect(m.guestsSeen(T0 + 5 * HOUR)).toEqual([ben.id]);
});
test("the owner is not counted as a guest", () => {
  m.arrive(owner, T0);
  expect(m.guestsSeen(T0)).toEqual([]);
  expect(m.roleOf(owner.id)).toBe("owner");
});
test("a stranger has no role", () => expect(m.roleOf(personId("stranger"))).toBeNull());
test("survives being saved and restored", () => {
  m.arrive(ben, T0);
  expect(Members.restore(roundTrip(m.toSnapshot())).toSnapshot()).toEqual(m.toSnapshot());
});
