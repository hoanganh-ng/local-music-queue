import { env } from "cloudflare:workers";
import { personId } from "@lmq/core/domain/ids.ts";
import { expect, test, vi } from "vitest";
import { keyedHash, readSession, sessionCookie } from "../src/session.ts";
import { readSigned, signValue } from "../src/signed-value.ts";

const now = 1_800_000_000_000;
const profile = { id: personId("test-person"), name: "Ánh 🎵", picture: null };

test("signed values round-trip UTF-8, verify through Web Crypto and use base64url", async () => {
  const verify = vi.spyOn(crypto.subtle, "verify");
  try {
    const value = "\uFEFFXin chào 🎵";
    const text = await signValue("session", value, env.SESSION_KEY);
    expect(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(text)).toBe(true);
    expect(await readSigned("session", text, env.SESSION_KEY)).toBe(value);
    expect(verify.mock.calls.length).toBe(1);
    const [algorithm, key] = verify.mock.calls[0] ?? [];
    expect(algorithm).toBe("HMAC");
    expect(key?.algorithm).toMatchObject({ name: "HMAC", hash: { name: "SHA-256" } });
  } finally {
    verify.mockRestore();
  }
});

test("signed values cannot be used for another purpose or with another key", async () => {
  const purposes = ["session", "sign-in", "attempt", "who"] as const;
  for (const purpose of purposes) {
    const signed = await signValue(purpose, "test-value", env.SESSION_KEY);
    expect(await readSigned(purpose, signed, "different-fake-test-key")).toBeNull();
    for (const other of purposes.filter((value) => value !== purpose)) {
      expect(await readSigned(other, signed, env.SESSION_KEY)).toBeNull();
    }
  }
});

test("a changed signature or a different spelling of its base64url bytes is refused", async () => {
  const text = await signValue("session", "test-value", env.SESSION_KEY);
  const [body, tag = ""] = text.split(".");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const last = alphabet.indexOf(tag.slice(-1));
  const alias = `${tag.slice(0, -1)}${alphabet[last + 1]}`;
  const changed = `${tag[0] === "A" ? "B" : "A"}${tag.slice(1)}`;
  expect(await readSigned("session", `${body}.${alias}`, env.SESSION_KEY)).toBeNull();
  expect(await readSigned("session", `${body}.${changed}`, env.SESSION_KEY)).toBeNull();
  expect(await readSigned("session", `${text}.extra`, env.SESSION_KEY)).toBeNull();
});

test.each(["", "a", ".", "!invalid.test", "valid.a", "dGVzdA.dGVzdA.extra"])(
  "an ill-formed signed value is refused (%j)",
  async (text) => expect(await readSigned("session", text, env.SESSION_KEY)).toBeNull(),
);

test("the same account has a stable opaque hash, separated by key and purpose", async () => {
  const hash = await keyedHash("who", profile.id, env.SESSION_KEY);
  expect(/^[A-Za-z0-9_-]{43}$/.test(hash)).toBe(true);
  expect(hash === (await keyedHash("who", profile.id, env.SESSION_KEY))).toBe(true);
  expect(hash === (await keyedHash("who", profile.id, "different-fake-test-key"))).toBe(false);
  expect(hash === (await keyedHash("attempt", profile.id, env.SESSION_KEY))).toBe(false);
  expect(hash === (await keyedHash("who", personId("other-test-person"), env.SESSION_KEY))).toBe(
    false,
  );
});

test("a valid session can be read alongside other cookies", async () => {
  const session = { profile, expiresAt: now + 1 };
  const cookie = (await sessionCookie(session, env.SESSION_KEY)).split(";")[0];
  const request = new Request(env.PUBLIC_URL, {
    headers: { Cookie: `test=value; ${cookie}; other=value` },
  });
  expect(await readSession(request, env.SESSION_KEY, now)).toEqual(session);
});

test.each([
  ["broken JSON", "{"],
  ["missing profile", JSON.stringify({ expiresAt: now + 1 })],
  ["wrong expiry type", JSON.stringify({ profile, expiresAt: "tomorrow" })],
  [
    "nonfinite expiry",
    JSON.stringify({ profile, expiresAt: 0 }).replace('"expiresAt":0', '"expiresAt":1e999'),
  ],
  ["empty profile ID", JSON.stringify({ profile: { ...profile, id: "" }, expiresAt: now + 1 })],
  [
    "wrong profile name type",
    JSON.stringify({ profile: { ...profile, name: [] }, expiresAt: now + 1 }),
  ],
  [
    "wrong picture type",
    JSON.stringify({ profile: { ...profile, picture: 1 }, expiresAt: now + 1 }),
  ],
])("a signed session with %s is refused", async (_name, value) => {
  const signed = await signValue("session", value, env.SESSION_KEY);
  const request = new Request(env.PUBLIC_URL, { headers: { Cookie: `__Host-session=${signed}` } });
  expect(await readSession(request, env.SESSION_KEY, now)).toBeNull();
});
