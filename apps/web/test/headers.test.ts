import { expect, test } from "vitest";
import headers from "../public/_headers?raw";

// A missing asset is answered with the Home page, so nothing may be kept for long under its address.
test("sends the security policy and lets no browser keep a file as unchanging", () => {
  expect(headers).toContain(
    "Content-Security-Policy: default-src 'self'; img-src 'self' https://i.ytimg.com; frame-ancestors 'none'",
  );
  expect(headers).not.toContain("immutable");
});
