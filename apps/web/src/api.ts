import { parseMessage } from "@lmq/protocol/connection.ts";
import * as v from "valibot";

export type Fetch = (path: string, init?: RequestInit) => Promise<Response>;
/** A reason is "signed-out", or one of the cloud's refusals. */
export type Reply<Value> =
  { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly reason: string };

const me = v.object({ name: v.string() });
// Missing for a moment after a deploy, while the Registry still runs the version before sleep.
const shownRoom = v.object({ id: v.string(), code: v.string(), turn: v.optional(v.number(), 1) });
const speaker = v.object({
  pairing: v.string(),
  name: v.nullable(v.string()),
  isWaiting: v.boolean(),
  room: v.nullable(shownRoom),
  sleeping: v.optional(v.nullable(shownRoom), null),
});
const speakers = v.object({ speakers: v.array(speaker) });
const paired = v.object({ pairing: v.string() });
const room = v.object({ room: v.string() });
const nothing = v.object({});
const refusal = v.object({ refused: v.string() });

/** A room as a card or a question showed it. */
export type Seen = { readonly id: string; readonly turn: number };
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
    unpair: (body: { pairing: string; room: Seen | null }) =>
      call(nothing, "/api/unpair-player", post(body)),
    /** `sleeps` is the open room that the person agreed to stop. */
    start: (body: { pairing: string; wakes: Seen | null; sleeps: Seen | null }) =>
      call(room, "/api/rooms", post(body)),
    join: (code: string) => call(room, "/api/join", post({ code })),
    signOut: () => call(nothing, "/auth/sign-out", post()),
  };
}

/** Only what the cloud compares. */
export function seenOf(shown: Seen | null): Seen | null {
  return shown && { id: shown.id, turn: shown.turn };
}
