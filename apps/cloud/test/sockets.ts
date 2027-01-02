import { env } from "cloudflare:workers";
import { type RoomId, roomId } from "@lmq/core/domain/ids.ts";
import { PAIRING_CODE_LIFETIME_MS } from "@lmq/core/domain/limits.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import type { Seen } from "@lmq/core/domain/open-rooms.ts";
import { PLAYER_VERSION, PLAYER_VERSION_HEADER, parseMessage } from "@lmq/protocol/connection.ts";
import { ToPage } from "@lmq/protocol/to-page.ts";
import { ToPlayer } from "@lmq/protocol/to-player.ts";
import * as v from "valibot";
import { expect } from "vitest";
import { sessionCookie } from "../src/session.ts";
import { base64Url } from "../src/signed-value.ts";
import worker from "../src/worker.ts";

export const routes = [
  "/api/speakers",
  "/api/pair",
  "/api/rooms",
  "/api/join",
  "/api/name-speaker",
  "/api/unpair-player",
] as const;
export type ApiRoute = (typeof routes)[number];

const sockets: WebSocket[] = [];

export async function closeSockets(): Promise<void> {
  for (const socket of sockets.splice(0)) {
    if (socket.readyState === WebSocket.OPEN) socket.close(1000);
  }
}

export function secret(n: number): string {
  const bytes = new Uint8Array(32);
  bytes[0] = n;
  return base64Url(bytes);
}

export function playerRequest(credential: string | null, extra: HeadersInit = {}, bindings = env) {
  const headers = new Headers({
    Upgrade: "websocket",
    [PLAYER_VERSION_HEADER]: String(PLAYER_VERSION),
  });
  if (credential !== null) headers.set("Authorization", `Bearer ${credential}`);
  for (const [key, value] of new Headers(extra)) headers.set(key, value);
  return worker.fetch(new Request(`${env.PUBLIC_URL}/api/player`, { headers }), bindings);
}

export async function connect(credential: string, headers?: HeadersInit) {
  return listen(await playerRequest(credential, headers), ToPlayer);
}

export function listen<S extends Parameters<typeof parseMessage>[0]>(
  response: Response,
  schema: S,
) {
  expect(response.status).toBe(101);
  const socket = response.webSocket;
  if (socket === null) throw new Error("No socket");
  sockets.push(socket);
  const queued: string[] = [];
  let wake: (() => void) | undefined;
  let finish: ((code: number) => void) | undefined;
  const closed = new Promise<number>((resolve) => {
    finish = resolve;
  });
  let closeCode: number | undefined;
  socket.addEventListener("message", ({ data }: MessageEvent) => {
    if (typeof data !== "string") return;
    queued.push(data);
    wake?.();
  });
  socket.addEventListener("close", ({ code }: CloseEvent) => {
    closeCode = code;
    finish?.(code);
    wake?.();
  });
  socket.accept();

  async function raw() {
    while (queued.length === 0) {
      if (closeCode !== undefined) throw new Error(`Socket closed with ${closeCode}`);
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
    return queued.shift() ?? "";
  }

  return {
    socket,
    closed,
    raw,
    queued: () => queued.slice(),
    next: async () => parseMessage(schema, await raw()),
    close: async () => {
      socket.close(1000);
      await closed;
    },
  };
}

export async function offered(player: Awaited<ReturnType<typeof connect>>) {
  const message = await player.next();
  expect(message?.type).toBe("pairing-code");
  if (message?.type !== "pairing-code") throw new Error("No pairing code");
  expect(message.expiresAt).toBeGreaterThan(Date.now() + PAIRING_CODE_LIFETIME_MS - 30_000);
  return message.code;
}

export async function pairSpeaker(by: Profile, credential = secret(1), headers?: HeadersInit) {
  const player = await connect(credential, headers);
  const code = await offered(player);
  const pairing = await pairWith(by, typed(code));
  expect(await player.next()).toEqual({ type: "waiting" });
  return { player, code, pairing };
}

/** Answers the new pairing. */
export async function pairWith(by: Profile, code: string): Promise<string> {
  const response = await api("/api/pair", by, { code });
  expect(response.status).toBe(200);
  return v.parse(v.object({ pairing: v.string() }), await response.json()).pairing;
}

export function typed(code: string) {
  return ` ${code.slice(0, 2)}-${code.slice(2).toLowerCase()} `;
}

export async function cookie(by: Profile, expiresAt = Date.now() + 60_000): Promise<string> {
  return (await sessionCookie({ profile: by, expiresAt }, env.SESSION_KEY)).split(";")[0] ?? "";
}

export async function api(
  path: ApiRoute,
  by: Profile | null,
  body?: object,
  extra: HeadersInit = {},
  bindings = env,
) {
  const headers = new Headers({ Origin: env.PUBLIC_URL });
  if (by !== null) headers.set("Cookie", await cookie(by));
  for (const [key, value] of new Headers(extra)) headers.set(key, value);
  const init: RequestInit = { method: path === "/api/speakers" ? "GET" : "POST", headers };
  if (init.method === "POST" && body !== undefined) {
    headers.set("Content-Type", "application/json");
    init.body = JSON.stringify(body);
  }
  return worker.fetch(new Request(`${env.PUBLIC_URL}${path}`, init), bindings);
}

export async function answer(response: Response, status: number, payload: object) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual(payload);
}

export function refusal(response: Response, status: number, refused: string) {
  return answer(response, status, { refused });
}

const shownRoom = v.nullable(v.object({ id: v.string(), code: v.string(), turn: v.number() }));
const speakersAnswer = v.object({
  speakers: v.array(
    v.object({
      pairing: v.string(),
      name: v.nullable(v.string()),
      isWaiting: v.boolean(),
      room: shownRoom,
      sleeping: shownRoom,
    }),
  ),
});

export async function speakers(by: Profile) {
  const response = await api("/api/speakers", by);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return v.parse(speakersAnswer, await response.json()).speakers;
}

/** On the given speaker, or on the one this person paired first. */
export async function start(
  by: Profile,
  chosen?: string,
  seen: { wakes?: Seen; sleeps?: Seen } = {},
) {
  const pairing = chosen ?? (await speakers(by))[0]?.pairing;
  const response = await api("/api/rooms", by, { pairing, wakes: null, sleeps: null, ...seen });
  expect(response.status).toBe(200);
  return roomId(v.parse(v.object({ room: v.string() }), await response.json()).room);
}

export async function join(by: Profile, code: string): Promise<RoomId> {
  const response = await api("/api/join", by, { code });
  expect(response.status).toBe(200);
  const value: unknown = await response.json();
  if (
    typeof value !== "object" ||
    value === null ||
    !("room" in value) ||
    typeof value.room !== "string"
  ) {
    throw new Error("No room in join response");
  }
  return roomId(value.room);
}

export function interceptFetch<O extends Rpc.DurableObjectBranded>(
  namespace: DurableObjectNamespace<O>,
  fetch: (stub: DurableObjectStub<O>, request: Request) => Response | Promise<Response>,
): DurableObjectNamespace<O> {
  return new Proxy(namespace, {
    get(target, key) {
      if (key === "get") {
        return (id: DurableObjectId) => {
          const stub = target.get(id);
          return new Proxy(stub, {
            get(target, key) {
              if (key === "fetch") return (request: Request) => fetch(stub, request);
              return Reflect.get(target, key);
            },
          });
        };
      }
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export async function pageRequest(
  room: RoomId,
  by: Profile | null,
  extra: HeadersInit = {},
  query = "deliberate=1",
  bindings = env,
) {
  const headers = new Headers({ Upgrade: "websocket", Origin: env.PUBLIC_URL });
  if (by !== null) headers.set("Cookie", await cookie(by));
  for (const [key, value] of new Headers(extra)) headers.set(key, value);
  const suffix = query === "" ? "" : `?${query}`;
  return worker.fetch(
    new Request(`${env.PUBLIC_URL}/api/rooms/${room}/page${suffix}`, { headers }),
    bindings,
  );
}

export async function openPage(room: RoomId, by: Profile, extra?: HeadersInit, query?: string) {
  return listen(await pageRequest(room, by, extra, query), ToPage);
}
