import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readSigned, signValue } from "../src/signed-value.ts";
import workerEntry from "../src/worker.ts";

const signInAge = 600;
const sessionAge = 2_592_000;
const now = 1_800_000_000_000;
const code = "fake-authorization-code";
const fakePerson = "test-google-person";
const redirectUri = `${env.PUBLIC_URL}/auth/google/callback`;
const tokenEndpoint = vi.fn<typeof fetch>();
const warn = vi.fn();

beforeEach(() => {
  tokenEndpoint.mockReset().mockResolvedValue(new Response(null, { status: 400 }));
  vi.stubGlobal("fetch", tokenEndpoint);
  vi.spyOn(Date, "now").mockReturnValue(now);
  warn.mockReset();
  vi.spyOn(console, "warn").mockImplementation(warn);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("success returns to /r/ABCDEF", async () => {
  const start = await startSignIn("/r/ABCDEF");
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  const response = await callback(start);
  expect(tokenEndpoint.mock.calls.length).toBe(1);
  const [input, init] = tokenEndpoint.mock.calls[0] ?? [];
  if (input === undefined) throw new Error("Missing token endpoint request");
  const request = new Request(input, init);
  expect(request.url).toBe("https://oauth2.googleapis.com/token");
  expect(request.method).toBe("POST");
  expect(request.redirect).toBe("manual");
  expect(request.headers.get("Content-Type")).toMatch(/^application\/x-www-form-urlencoded/);
  const form = new URLSearchParams(await request.text());
  expect(form.get("client_id")).toBe(env.GOOGLE_CLIENT_ID);
  expect(form.get("client_secret") === env.GOOGLE_CLIENT_SECRET).toBe(true);
  expect(form.get("code") === code).toBe(true);
  expect(form.get("grant_type")).toBe("authorization_code");
  expect(form.get("redirect_uri")).toBe(redirectUri);
  const verifier = form.get("code_verifier") ?? "";
  expect(/^[A-Za-z0-9_-]{43}$/.test(verifier)).toBe(true);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  expect(base64Url(new Uint8Array(digest)) === start.params.get("code_challenge")).toBe(true);

  expectRedirect(response, "/r/ABCDEF");
  expectCookie(response, "__Host-sign-in", 0);
  const session = expectCookie(response, "__Host-session", sessionAge);
  const [, signed = ""] = session.split("=");
  const text = await readSigned("session", signed, env.SESSION_KEY);
  const saved: unknown = JSON.parse(text ?? "null");
  expect(saved).toEqual({
    profile: { id: fakePerson, name: "Nguyễn Ánh 🎵", picture: "https://picture.invalid/guest" },
    expiresAt: now + sessionAge * 1_000,
  });
  const me = await worker("/api/me", { headers: { Cookie: session } });
  expect(me.status).toBe(200);
  expect(me.headers.get("Cache-Control")).toBe("no-store");
  expect(await me.json()).toEqual({
    name: "Nguyễn Ánh 🎵",
    who: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    expiresAt: now + sessionAge * 1_000,
  });
});

test("starts an authorization code flow with fresh state, nonce and PKCE S256", async () => {
  const first = await startSignIn();
  const second = await startSignIn();
  expect(first.url.origin + first.url.pathname).toBe(
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  expect(first.params.get("client_id")).toBe(env.GOOGLE_CLIENT_ID);
  expect(first.params.get("redirect_uri")).toBe(redirectUri);
  expect(first.params.get("scope")).toBe("openid profile");
  expect(first.params.get("response_type")).toBe("code");
  expect(first.params.get("code_challenge_method")).toBe("S256");
  const values = [
    first.state,
    first.nonce,
    first.params.get("code_challenge"),
    second.state,
    second.nonce,
    second.params.get("code_challenge"),
  ];
  for (const value of values) expect(/^[A-Za-z0-9_-]{43}$/.test(value ?? "")).toBe(true);
  expect(new Set(values).size).toBe(values.length);
  expect(tokenEndpoint.mock.calls.length).toBe(0);
});

test("wrong state", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  await expectFailure(await callback(start, { state: "test-wrong-state" }), "state");
  expect(tokenEndpoint.mock.calls.length).toBe(0);
});

test.each([
  ["wrong nonce", { nonce: "test-wrong-nonce" }, "nonce"],
  ["expired token", { exp: now / 1_000 }, "expiry"],
  ["wrong type for token expiry", { exp: "tomorrow" }, "id-token"],
  ["wrong audience", { aud: "test-other-client" }, "audience"],
  ["wrong issuer", { iss: "https://invalid.example" }, "issuer"],
  ["missing account ID", { sub: undefined }, "id-token"],
  ["empty account ID", { sub: "" }, "id-token"],
  ["a numeric account ID", { sub: 123 }, "id-token"],
  ["a numeric name", { name: 123 }, "id-token"],
  ["a numeric picture", { picture: 123 }, "id-token"],
])("%s", async (_title, claims, reason) => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce, claims));
  await expectFailure(await callback(start), reason);
  expect(tokenEndpoint.mock.calls.length).toBe(1);
});

test("a second use of the same callback", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  const first = await callback(start);
  expectRedirect(first, "/");
  expectCookie(first, "__Host-session", sessionAge);
  const cleared = expectCookie(first, "__Host-sign-in", 0);
  await expectFailure(await callback(start, {}, cleared), "sign-in-cookie");
  expect(tokenEndpoint.mock.calls.length).toBe(1);

  // A copied cookie can still be sent, but Google only redeems the code once.
  await expectFailure(await callback(start), "token-exchange");
  expect(tokenEndpoint.mock.calls.length).toBe(2);
});

test.each([
  "//evil.example",
  "/\\evil.example",
  "https://evil.example",
  `//${new URL(env.PUBLIC_URL).host}/r/RELATIVE`,
  `/\\${new URL(env.PUBLIC_URL).host}/r/BACKSLASH`,
  `${env.PUBLIC_URL}/r/NOT-ALLOWED`,
  "/\t/evil.example",
])("return address %j leads to /", async (returnPath) => {
  const start = await startSignIn(returnPath);
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  expectRedirect(await callback(start), "/");
});

test.each([
  ["no name gives Guest", undefined, "Guest"],
  ["a blank name gives Guest", " \t ", "Guest"],
  ["a name is cut to the protocol's 100-character limit", "A".repeat(101), "A".repeat(100)],
  ["an emoji at the limit is kept whole", `${"A".repeat(98)}🎵z`, `${"A".repeat(98)}🎵`],
  ["an emoji beyond the limit is left out whole", `${"A".repeat(99)}🎵`, "A".repeat(99)],
  [
    "a combined character beyond the limit is left out whole",
    `${"A".repeat(99)}a\u0301`,
    "A".repeat(99),
  ],
])("%s", async (_title, name, expected) => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce, { name, iss: "accounts.google.com" }));
  const session = expectCookie(await callback(start), "__Host-session", sessionAge);
  const me = await worker("/api/me", { headers: { Cookie: session } });
  expect(me.status).toBe(200);
  expect(await me.json()).toMatchObject({ name: expected });
});

test("a changed cookie is refused", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  const session = expectCookie(await callback(start), "__Host-session", sessionAge);
  const changed = changeCookieBody(session, {
    profile: { id: "different-test-person", name: "Changed name", picture: null },
    expiresAt: now + sessionAge * 1_000,
  });
  expect((await worker("/api/me", { headers: { Cookie: changed } })).status).toBe(401);
});

test("a changed sign-in cookie is refused before the token exchange", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  const changed = changeCookieBody(start.cookie, {
    state: start.state,
    nonce: start.nonce,
    verifier: "changed-test-verifier",
    returnPath: "/r/CHANGED",
    expiresAt: now + signInAge * 1_000,
  });
  await expectFailure(await callback(start, {}, changed), "sign-in-cookie");
  expect(tokenEndpoint.mock.calls.length).toBe(0);
});

test("a sign-in cookie is not a session", async () => {
  const { cookie } = await startSignIn();
  for (const altered of [cookie, cookie.replace("__Host-sign-in=", "__Host-session=")]) {
    expect((await worker("/api/me", { headers: { Cookie: altered } })).status).toBe(401);
  }
});

test("a sign-in cookie expires on the server at ten minutes", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce, { exp: now / 1_000 + 3_600 }));
  vi.mocked(Date.now).mockReturnValue(now + signInAge * 1_000);
  await expectFailure(await callback(start), "sign-in-cookie");
  expect(tokenEndpoint.mock.calls.length).toBe(0);
});

test.each([
  ["state", 42],
  ["nonce", []],
  ["verifier", null],
  ["returnPath", {}],
  ["expiresAt", "tomorrow"],
])("a signed sign-in cookie with invalid %s is refused", async (field, value) => {
  const start = await startSignIn();
  const pending = {
    state: start.state,
    nonce: start.nonce,
    verifier: "test-verifier",
    returnPath: "/",
    expiresAt: now + 1,
    [field]: value,
  };
  const signed = await signValue("sign-in", JSON.stringify(pending), env.SESSION_KEY);
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  await expectFailure(await callback(start, {}, `__Host-sign-in=${signed}`), "sign-in-cookie");
  expect(tokenEndpoint.mock.calls.length).toBe(0);
});

test("a session expires on the server at thirty days", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  const session = expectCookie(await callback(start), "__Host-session", sessionAge);
  vi.mocked(Date.now).mockReturnValue(now + sessionAge * 1_000 - 1);
  expect((await worker("/api/me", { headers: { Cookie: session } })).status).toBe(200);
  vi.mocked(Date.now).mockReturnValue(now + sessionAge * 1_000);
  expect((await worker("/api/me", { headers: { Cookie: session } })).status).toBe(401);
});

test.each([undefined, "null", `${env.PUBLIC_URL}.invalid.example`, `${env.PUBLIC_URL}/`])(
  "a POST without our Origin is 403 (%s)",
  async (origin) => {
    const headers = origin === undefined ? {} : { Origin: origin };
    for (const path of ["/auth/sign-out", "/unknown"]) {
      const response = await worker(path, { method: "POST", headers });
      expect(response.status).toBe(403);
      expect(response.headers.getSetCookie().length).toBe(0);
    }
  },
);

test("sign-out from our Origin clears the session cookie", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  const cookie = expectCookie(await callback(start), "__Host-session", sessionAge);
  const response = await worker("/auth/sign-out", {
    method: "POST",
    headers: { Origin: env.PUBLIC_URL, Cookie: cookie },
  });
  expect(response.status).toBe(204);
  const cleared = expectCookie(response, "__Host-session", 0);
  expect((await worker("/api/me", { headers: { Cookie: cleared } })).status).toBe(401);
});

test("GET sign-out has no effect and /api/me requires a session", async () => {
  const response = await worker("/auth/sign-out");
  expect(response.status).toBe(404);
  expect(response.headers.getSetCookie().length).toBe(0);
  expect((await worker("/api/me")).status).toBe(401);
});

test("a callback without a code fails before the token exchange", async () => {
  const start = await startSignIn();
  await expectFailure(await callback(start, { code: "" }), "code");
  expect(tokenEndpoint.mock.calls.length).toBe(0);
});

test("a network error fails sign-in without logging request details", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockRejectedValueOnce(new Error("private request detail"));
  await expectFailure(await callback(start), "token-exchange");
});

test("a redirect from the token endpoint is refused", async () => {
  const start = await startSignIn();
  const answer = new Response(await idToken(start.nonce).text(), {
    status: 302,
    headers: { Location: "https://other-token-endpoint.invalid" },
  });
  tokenEndpoint.mockResolvedValueOnce(answer);
  await expectFailure(await callback(start), "token-exchange");
  expect(tokenEndpoint.mock.calls.length).toBe(1);
});

test("a failed session signature still clears the sign-in cookie", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce));
  vi.spyOn(crypto.subtle, "sign").mockRejectedValueOnce(new Error("private signing detail"));
  await expectFailure(await callback(start), "callback");
});

test("the callback checks expiry after the token exchange", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockImplementationOnce(async () => {
    vi.mocked(Date.now).mockReturnValue(now + 300_000);
    return idToken(start.nonce);
  });
  await expectFailure(await callback(start), "expiry");
});

test("a nonfinite token expiry is refused", async () => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(idToken(start.nonce, { exp: "test-infinity" }));
  await expectFailure(await callback(start), "id-token");
});

test.each([
  ["unreadable JSON", () => new Response("{")],
  ["missing ID token", () => Response.json({})],
  ["wrong ID token type", () => Response.json({ id_token: 42 })],
  ["unreadable JWT claims", () => Response.json({ id_token: "e30.ew.dGVzdA" })],
])("%s fails sign-in", async (_title, response) => {
  const start = await startSignIn();
  tokenEndpoint.mockResolvedValueOnce(response());
  await expectFailure(await callback(start), "id-token");
});

test.each(["missing JWT header", "missing JWT signature", "extra JWT part"] as const)(
  "%s is refused even with valid claims",
  async (kind) => {
    const start = await startSignIn();
    const [header, claims, signature] = fakeJwt(start.nonce).split(".");
    const malformed = {
      "missing JWT header": `.${claims}.${signature}`,
      "missing JWT signature": `${header}.${claims}`,
      "extra JWT part": `${header}.${claims}.${signature}.extra`,
    };
    tokenEndpoint.mockResolvedValueOnce(Response.json({ id_token: malformed[kind] }));
    await expectFailure(await callback(start), "id-token");
  },
);

function worker(path: string, init?: RequestInit): Promise<Response> {
  return workerEntry.fetch(new Request(`${env.PUBLIC_URL}${path}`, init), env);
}

async function startSignIn(returnPath?: string) {
  const query = returnPath === undefined ? "" : `?${new URLSearchParams({ return: returnPath })}`;
  const response = await worker(`/auth/google/start${query}`);
  expect(response.status).toBe(302);
  const url = new URL(response.headers.get("Location") ?? "https://missing.invalid");
  return {
    url,
    params: url.searchParams,
    state: url.searchParams.get("state") ?? "",
    nonce: url.searchParams.get("nonce") ?? "",
    cookie: expectCookie(response, "__Host-sign-in", signInAge),
  };
}

function callback(
  start: Awaited<ReturnType<typeof startSignIn>>,
  query: Record<string, string> = {},
  cookie = start.cookie,
) {
  const params = new URLSearchParams({ state: start.state, code, ...query });
  return worker(`/auth/google/callback?${params}`, { headers: { Cookie: cookie } });
}

function idToken(nonce: string, changes: Record<string, unknown> = {}): Response {
  return Response.json({ id_token: fakeJwt(nonce, changes) });
}

function fakeJwt(nonce: string, changes: Record<string, unknown> = {}): string {
  const claims = JSON.stringify({
    iss: "https://accounts.google.com",
    aud: env.GOOGLE_CLIENT_ID,
    exp: now / 1_000 + 300,
    nonce,
    sub: fakePerson,
    name: "Nguyễn Ánh 🎵",
    picture: "https://picture.invalid/guest",
    email: "test-field-to-drop",
    ...changes,
  });
  const payload = base64Url(new TextEncoder().encode(claims.replace('"test-infinity"', "1e999")));
  return `e30.${payload}.dGVzdC1zaWduYXR1cmU`;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function changeCookieBody(cookie: string, body: object): string {
  const [name, value = ""] = cookie.split("=");
  const [, tag] = value.split(".");
  return `${name}=${base64Url(new TextEncoder().encode(JSON.stringify(body)))}.${tag}`;
}

function expectCookie(response: Response, name: string, age: number): string {
  const header = response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`));
  const [pair = "", ...attributes] = header?.split("; ") ?? [];
  expect(header !== undefined).toBe(true);
  expect(attributes).toEqual(
    expect.arrayContaining([`Max-Age=${age}`, "HttpOnly", "Secure", "SameSite=Lax", "Path=/"]),
  );
  expect(attributes.some((attribute) => /^Domain=/i.test(attribute))).toBe(false);
  expect(pair === `${name}=`).toBe(age === 0);
  return pair;
}

function expectRedirect(response: Response, path: string): void {
  expect(response.status).toBe(302);
  const location = response.headers.get("Location");
  expect(location !== null).toBe(true);
  expect(new URL(location ?? "", env.PUBLIC_URL).href).toBe(`${env.PUBLIC_URL}${path}`);
}

async function expectFailure(response: Response, reason: string): Promise<void> {
  expectRedirect(response, "/?sign-in=failed");
  expectCookie(response, "__Host-sign-in", 0);
  expect(response.headers.getSetCookie().length).toBe(1);
  expect(await response.text()).toBe("");
  expect(warn.mock.lastCall?.length).toBe(2);
  expect(warn.mock.lastCall?.[0] === "Google sign-in failed").toBe(true);
  expect(warn.mock.lastCall?.[1] === reason).toBe(true);
}
