import { expect, test } from "vitest";
import { makeCode, parseCode } from "../../src/domain/code.ts";

test("makes a code without look-alike characters", () =>
  expect(
    makeCode(
      Uint8Array.from({ length: 31 }, (_, i) => i),
      31,
    ),
  ).toBe("23456789ABCDEFGHJKMNPQRSTUVWXYZ"));
test("ignores bytes that would make some characters likelier", () =>
  expect(makeCode(Uint8Array.of(248, 255, 0, 1), 2)).toBe("23"));
test("makes no code from too few usable bytes", () =>
  expect(makeCode(Uint8Array.of(248, 0), 2)).toBeNull());
test("accepts a code in lower case with spaces and dashes", () =>
  expect(parseCode(" abc-2 3d ", 6)).toBe("ABC23D"));
test.each(["ABC23", "ABC2340", "ABC23O", ""])("refuses %j as a code", (typed) =>
  expect(parseCode(typed, 6)).toBeNull(),
);
