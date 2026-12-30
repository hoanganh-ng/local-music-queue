import { expect, test } from "vitest";
import { entryId, type PersonId, personId } from "../../src/domain/ids.ts";
import { actionsOf, isAllowed, mayRemove } from "../../src/domain/permissions.ts";
import type { QueueEntry } from "../../src/domain/queue.ts";
import { aSong } from "./builders.ts";

const ana = { id: personId("ana") };
const ben = { id: personId("ben") };
const owner = { id: personId("owner") };

function entry(name: string, addedBy: PersonId | "auto"): QueueEntry {
  return { id: entryId(name), song: aSong(name), addedBy };
}

test.each([
  ["search", true, true],
  ["add-song", true, true],
  ["remove-any-song", false, true],
  ["skip-directly", false, true],
  ["vote", true, false],
  ["move-song", false, true],
  ["control-playback", false, true],
  ["switch-auto-queue", false, true],
  ["end-room", false, true],
] as const)("%s: guest %s, owner %s", (action, guest, own) => {
  expect(isAllowed("guest", action)).toBe(guest);
  expect(isAllowed("owner", action)).toBe(own);
});
test("lists the actions each role may take", () => {
  expect(actionsOf("guest")).toEqual(["search", "add-song", "vote"]);
  expect(actionsOf("owner")).toEqual([
    "search",
    "add-song",
    "remove-any-song",
    "skip-directly",
    "move-song",
    "control-playback",
    "switch-auto-queue",
    "end-room",
  ]);
});
test("guests remove only their own songs", () => {
  expect(mayRemove("guest", ben.id, entry("a", ben.id))).toBe(true);
  expect(mayRemove("guest", ben.id, entry("a", ana.id))).toBe(false);
  expect(mayRemove("guest", ben.id, entry("a", "auto"))).toBe(false);
  expect(mayRemove("owner", owner.id, entry("a", ben.id))).toBe(true);
});
