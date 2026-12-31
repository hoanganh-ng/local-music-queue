import { personId } from "@lmq/core/domain/ids.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import { hostCookie, readCookie, sessionCookie, sessionLifetimeMs } from "./session.ts";
import { GoogleIdToken, GoogleTokenResponse, SignInCookie } from "./sign-in-shapes.ts";
import { base64Url, fromBase64Url, readSigned, signValue } from "./signed-value.ts";

const signInName = "__Host-sign-in";
const signInAgeSeconds = 10 * 60;
const callbackPath = "/auth/google/callback";
const googleAuthorization = "https://accounts.google.com/o/oauth2/v2/auth";
const googleToken = "https://oauth2.googleapis.com/token";

type Refusal =
  | "sign-in-cookie"
  | "state"
  | "code"
  | "token-exchange"
  | "id-token"
  | "issuer"
  | "audience"
  | "expiry"
  | "nonce"
  | "callback";

export async function startGoogleSignIn(returnPath: string | null, env: Env): Promise<Response> {
  const state = randomValue();
  const nonce = randomValue();
  const verifier = randomValue();
  const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const pending = JSON.stringify({
    state,
    nonce,
    verifier,
    returnPath: returnPath ?? "/",
    expiresAt: Date.now() + signInAgeSeconds * 1_000,
  });
  const signed = await signValue("sign-in", pending, env.SESSION_KEY);
  const url = new URL(googleAuthorization);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${env.PUBLIC_URL}${callbackPath}`,
    response_type: "code",
    scope: "openid profile",
    state,
    nonce,
    code_challenge: base64Url(new Uint8Array(challenge)),
    code_challenge_method: "S256",
  }).toString();
  return redirect(url.href, hostCookie(signInName, signed, signInAgeSeconds));
}

export async function finishGoogleSignIn(
  request: Request,
  params: URLSearchParams,
  env: Env,
): Promise<Response> {
  try {
    const cookie = readCookie(request, signInName);
    const signed = cookie === null ? null : await readSigned("sign-in", cookie, env.SESSION_KEY);
    const pending = signed === null ? null : parseMessage(SignInCookie, signed);
    if (pending === null || pending.expiresAt <= Date.now()) return failed(env, "sign-in-cookie");
    if (params.get("state") !== pending.state) return failed(env, "state");
    const code = params.get("code");
    if (!code) return failed(env, "code");

    const token = await exchangeCode(code, pending.verifier, env);
    if (token === null) return failed(env, "token-exchange");
    const claims = tokenClaims(token);
    if (claims === null) return failed(env, "id-token");
    const now = Date.now();
    if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") {
      return failed(env, "issuer");
    }
    if (claims.aud !== env.GOOGLE_CLIENT_ID) return failed(env, "audience");
    if (claims.exp <= now / 1_000) return failed(env, "expiry");
    if (claims.nonce !== pending.nonce) return failed(env, "nonce");

    const session = await sessionCookie(
      {
        profile: {
          id: personId(claims.sub),
          name: displayName(claims.name),
          picture: claims.picture ?? null,
        },
        expiresAt: now + sessionLifetimeMs,
      },
      env.SESSION_KEY,
    );
    return redirect(
      returnAddress(pending.returnPath, env.PUBLIC_URL),
      clearSignInCookie(),
      session,
    );
  } catch {
    return failed(env, "callback");
  }
}

function randomValue(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

async function exchangeCode(code: string, verifier: string, env: Env): Promise<string | null> {
  try {
    const response = await fetch(googleToken, {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${env.PUBLIC_URL}${callbackPath}`,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
    });
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}

function tokenClaims(text: string): GoogleIdToken | null {
  // The ID token comes from Google's HTTPS endpoint with redirects disabled.
  const token = parseMessage(GoogleTokenResponse, text);
  const [header, body = "", signature, extra] = token?.id_token.split(".") ?? [];
  if (!header || !signature || extra !== undefined) return null;
  const bytes = fromBase64Url(body);
  return bytes === null ? null : parseMessage(GoogleIdToken, new TextDecoder().decode(bytes));
}

function displayName(name: string | undefined): string {
  if (!name?.trim()) return "Guest";
  const maxLength = 100;
  if (name.length <= maxLength) return name;
  // A whole character must fit within the length the room protocol accepts.
  for (const { index, segment } of new Intl.Segmenter().segment(name)) {
    if (index + segment.length > maxLength) return name.slice(0, index) || "Guest";
  }
  return name;
}

function returnAddress(path: string, publicUrl: string): string {
  const home = `${publicUrl}/`;
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return home;
  const url = URL.parse(path, home);
  return url?.origin === publicUrl ? url.href : home;
}

function failed(env: Env, check: Refusal): Response {
  console.warn("Google sign-in failed", check);
  return redirect(`${env.PUBLIC_URL}/?sign-in=failed`, clearSignInCookie());
}

function clearSignInCookie(): string {
  return hostCookie(signInName, "", 0);
}

function redirect(location: string, cookie: string, session?: string): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  headers.append("Set-Cookie", cookie);
  if (session !== undefined) headers.append("Set-Cookie", session);
  return new Response(null, { status: 302, headers });
}
