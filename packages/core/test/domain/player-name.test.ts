import { expect, test } from "vitest";
import { parsePlayerName } from "../../src/domain/player-name.ts";

const tooLong = { ok: false, reason: "name-too-long" };

test("a name is made one line, and a blank one takes it away", () => {
  expect(parsePlayerName("  Living\r\n\t room\u0000 ")).toEqual({ ok: true, name: "Living room" });
  expect(parsePlayerName("Phòng khách")).toEqual({ ok: true, name: "Phòng khách" });
  for (const blank of ["", "  ", "\n\u2028\u0007"]) {
    expect(parsePlayerName(blank)).toEqual({ ok: true, name: null });
  }
});
test("none and too-long are names like any other", () => {
  for (const name of ["none", "too-long", "null"]) {
    expect(parsePlayerName(name)).toEqual({ ok: true, name });
  }
});
test("40 emoji of several parts are a name, 41 letters are not", () => {
  const family = "👨‍👩‍👧‍👦".repeat(40);
  expect(parsePlayerName(family)).toEqual({ ok: true, name: family });
  expect(parsePlayerName(` ${"a".repeat(40)} `)).toMatchObject({ ok: true });
  expect(parsePlayerName("a".repeat(41))).toEqual(tooLong);
  expect(parsePlayerName(`${family}👨‍👩‍👧‍👦`)).toEqual(tooLong);
});
