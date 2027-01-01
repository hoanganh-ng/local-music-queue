import { parseMessage } from "@lmq/protocol/connection.ts";
import * as v from "valibot";

export type Fetch = (path: string, init?: RequestInit) => Promise<Response>;
/** A reason is "signed-out", or one of the cloud's refusals. */
export type Reply<Value> =
  { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly reason: string };

const me = v.object({ name: v.string() });
const speaker = v.object({
  isPaired: v.boolean(),
  isWaiting: v.boolean(),
  room: v.nullable(v.object({ id: v.string(), code: v.string() })),
  // A cloud from before a rollout does not send it.
  pairing: v.optional(v.nullable(v.string())),
});
const room = v.object({ room: v.string() });
const nothing = v.object({});
const refusal = v.object({ refused: v.string() });

export type Api = ReturnType<typeof createApi>;

export function createApi(fetch: Fetch) {
  async function call<S extends v.GenericSchema>(
    schema: S,
    path: string,
    init?: RequestInit,
  ): Promise<Reply<v.InferOutput<S>>> {
    try {
      const response = await fetch(path, init);
      if (response.status === 401) return { ok: false, reason: "signed-out" };
      const text = response.status === 204 ? "{}" : await response.text();
      const value = response.ok ? parseMessage(schema, text) : null;
      if (value !== null) return { ok: true, value };
      return { ok: false, reason: parseMessage(refusal, text)?.refused ?? "try-again" };
    } catch {
      return { ok: false, reason: "try-again" };
    }
  }
  const post = (body?: object): RequestInit =>
    body === undefined ? { method: "POST" } : { method: "POST", body: JSON.stringify(body) };
  return {
    me: () => call(me, "/api/me"),
    speaker: () => call(speaker, "/api/speaker"),
    pair: (code: string) => call(nothing, "/api/pair", post({ code })),
    replace: (body: { code: string; pairing: string; room: string | null }) =>
      call(nothing, "/api/replace-player", post(body)),
    unpair: (body: { pairing: string; room: string | null }) =>
      call(nothing, "/api/unpair-player", post(body)),
    start: () => call(room, "/api/rooms", post()),
    join: (code: string) => call(room, "/api/join", post({ code })),
    signOut: () => call(nothing, "/auth/sign-out", post()),
  };
}
