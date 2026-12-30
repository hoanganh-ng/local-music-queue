import { expect, test } from "vitest";
import { lookupsInWindow, takeLookupSlot } from "../../src/domain/lookup-limit.ts";
import { T0 } from "./builders.ts";

test("allows ten lookups in a minute and frees a slot as each turns a minute old", () => {
  const ten = Array.from({ length: 10 }, () => T0);
  expect(takeLookupSlot(ten.slice(1), T0)).toHaveLength(10);
  expect(takeLookupSlot(ten, T0 + 59_999)).toBeNull();
  expect(takeLookupSlot(ten, T0 + 60_000)).toEqual([T0 + 60_000]);
});
test("keeps only the lookups still inside the minute, in order", () => {
  const asked = [T0, T0 + 10_000, T0 + 20_000];
  expect(takeLookupSlot(asked, T0 + 65_000)).toEqual([T0 + 10_000, T0 + 20_000, T0 + 65_000]);
  expect(asked).toHaveLength(3);
});
test("a lookup stops counting the moment it is a minute old", () => {
  const asked = [T0, T0 + 1, T0 + 30_000];
  expect(lookupsInWindow(asked, T0 + 60_000)).toEqual([T0 + 1, T0 + 30_000]);
  expect(lookupsInWindow(asked, T0 + 90_000)).toEqual([]);
  expect(asked).toHaveLength(3);
});
