import { type EpochMs, type PersonId, personId } from "@lmq/core/domain/ids.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import { SessionCookie } from "./sign-in-shapes.ts";
import { hmac, readSigned, signValue } from "./signed-value.ts";

type CookieName = "__Host-session" | "__Host-sign-in";
const sessionName = "__Host-session";
const sessionAgeSeconds = 30 * 24 * 60 * 60;
export const sessionLifetimeMs = sessionAgeSeconds * 1_000;

export type Session = { readonly profile: Profile; readonly expiresAt: EpochMs };

export async function readSession(
  request: Request,
  key: string,
  now: EpochMs,
): Promise<Session | null> {
  const cookie = readCookie(request, sessionName);
  if (cookie === null) return null;
  const text = await readSigned("session", cookie, key);
  const session = text === null ? null : parseMessage(SessionCookie, text);
  if (session === null || session.expiresAt <= now) return null;
  return {
    profile: { ...session.profile, id: personId(session.profile.id) },
    expiresAt: session.expiresAt,
  };
}

export async function sessionCookie(session: Session, key: string): Promise<string> {
  const { id, name, picture } = session.profile;
  const text = JSON.stringify({ profile: { id, name, picture }, expiresAt: session.expiresAt });
  const signed = await signValue("session", text, key);
  return hostCookie(sessionName, signed, sessionAgeSeconds);
}

export function keyedHash(
  purpose: "attempt" | "who",
  person: PersonId,
  key: string,
): Promise<string> {
  return hmac(purpose, person, key);
}

export function clearSessionCookie(): string {
  return hostCookie(sessionName, "", 0);
}

export function readCookie(request: Request, name: CookieName): string | null {
  const prefix = `${name}=`;
  for (const field of (request.headers.get("Cookie") ?? "").split(";")) {
    const cookie = field.trimStart();
    if (cookie.startsWith(prefix)) return cookie.slice(prefix.length);
  }
  return null;
}

export function hostCookie(name: CookieName, value: string, maxAge: number): string {
  return `${name}=${value}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax; Path=/`;
}
