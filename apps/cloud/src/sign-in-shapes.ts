import { nonnegativeInteger } from "@lmq/protocol/fields.ts";
import * as v from "valibot";

const accountId = v.pipe(v.string(), v.minLength(1));

export const SignInCookie = v.object({
  state: v.string(),
  nonce: v.string(),
  verifier: v.string(),
  returnPath: v.string(),
  expiresAt: nonnegativeInteger,
});

export const SessionCookie = v.object({
  profile: v.object({ id: accountId, name: v.string(), picture: v.nullable(v.string()) }),
  expiresAt: nonnegativeInteger,
});

export const GoogleTokenResponse = v.object({ id_token: v.string() });

export const GoogleIdToken = v.object({
  iss: v.string(),
  aud: v.string(),
  exp: v.pipe(v.number(), v.finite()),
  nonce: v.string(),
  sub: accountId,
  name: v.optional(v.string()),
  picture: v.optional(v.string()),
});

export type GoogleIdToken = v.InferOutput<typeof GoogleIdToken>;
