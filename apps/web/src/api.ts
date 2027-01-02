import { parseMessage } from "@lmq/protocol/connection.ts";
import * as v from "valibot";

export type Fetch = (path: string, init?: RequestInit) => Promise<Response>;
/** A reason is "signed-out", or one of the cloud's refusals. */
export type Reply<Value> =
  { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly reason: string };

const me = v.object({ name: v.string() });
const openRoom = v.object({ id: v.string(), code: v.string() });
const speaker = v.object({
  pairing: v.string(),
  name: v.nullable(v.string()),
  isWaiting: v.boolean(),
  room: v.nullable(openRoom),
});
const speakers = v.object({ speakers: v.array(speaker) });
const paired = v.object({ pairing: v.string() });
const room = v.object({ room: v.string() });
const nothing = v.object({});
const refusal = v.object({ refused: v.string() });

export type Speaker = v.InferOutput<typeof speaker>;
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
    speakers: () => call(speakers, "/api/speakers"),
    pair: (code: string) => call(paired, "/api/pair", post({ code })),
    nameSpeaker: (body: { pairing: string; name: string }) =>
      call(nothing, "/api/name-speaker", post(body)),
    unpair: (body: { pairing: string; room: string | null }) =>
      call(nothing, "/api/unpair-player", post(body)),
    /** `ends` is the open room that the person agreed to end. */
    start: (body: { pairing: string; ends: string | null }) => call(room, "/api/rooms", post(body)),
    join: (code: string) => call(room, "/api/join", post({ code })),
    signOut: () => call(nothing, "/auth/sign-out", post()),
  };
}
