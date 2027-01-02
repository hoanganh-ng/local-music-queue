import { expect, test } from "vitest";
import { isNewer, parseVersion } from "../src/version.ts";

test("a version outside the strict shape is refused", () => {
  expect(parseVersion("../x")).toBeNull();
  expect(parseVersion("1.2")).toBeNull();
  expect(parseVersion("1.2.3-a")).toBeNull();
  expect(parseVersion("")).toBeNull();
});

test("a version of the strict shape is kept", () => {
  expect(parseVersion("0.1.0")).toBe("0.1.0");
  expect(parseVersion("10.20.30")).toBe("10.20.30");
});

test("a newer version is decided by number", () => {
  const older = parseVersion("0.9.0");
  const newer = parseVersion("0.10.0");
  if (older === null || newer === null) throw new Error("Expected versions");
  expect(isNewer(newer, older)).toBe(true);
  expect(isNewer(older, newer)).toBe(false);
  expect(isNewer(older, older)).toBe(false);
});
