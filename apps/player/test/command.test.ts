import { expect, test, vi } from "vitest";
import { command } from "../src/installed/command.ts";

const words = ["status", "update", "back", "sound", "stop", "start", "uninstall"];

test("root is refused by every command", async () => {
  const open = vi.fn(async () => {
    throw new Error("Must not read anything");
  });
  const print = vi.fn();
  for (const args of [
    ["run"],
    ["switch"],
    ["install"],
    ["owner"],
    ...words.map((word) => ["owner", word]),
    ["unknown"],
  ]) {
    print.mockClear();
    expect(await command(args, 0, print, open)).toBe(1);
    expect(print.mock.calls).toEqual([["Run this as yourself, not as root."]]);
  }
  expect(open).not.toHaveBeenCalled();
});

test("anything else prints just the seven commands and exits with 2", async () => {
  const open = vi.fn(async () => {
    throw new Error("Must not start anything");
  });
  for (const args of [
    [],
    ["status"],
    ["owner", "run"],
    ["owner", "status", "extra"],
    ["install", "extra"],
    ["owner", "toString"],
  ]) {
    const lines: string[] = [];
    expect(await command(args, 1000, (line) => lines.push(line), open)).toBe(2);
    expect(lines.map((line) => line.split(" ")[1])).toEqual(words);
  }
  expect(open).not.toHaveBeenCalled();
});
