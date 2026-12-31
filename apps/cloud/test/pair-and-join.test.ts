import { evictDurableObject, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { type RoomId, roomId } from "@lmq/core/domain/ids.ts";
import {
  MAX_WRONG_PAIRING_CODES,
  MAX_WRONG_ROOM_CODES,
  PAIRING_CODE_LIFETIME_MS,
} from "@lmq/core/domain/limits.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import {
  CLOSED,
  KEEP_ALIVE,
  PLAYER_VERSION,
  PLAYER_VERSION_HEADER,
  parseMessage,
} from "@lmq/protocol/connection.ts";
import { ToPlayer } from "@lmq/protocol/to-player.ts";
import { afterEach, expect, test } from "vitest";
import { keyedHash, sessionCookie } from "../src/session.ts";
import { base64Url } from "../src/signed-value.ts";
import worker from "../src/worker.ts";
import { profile, registry, room, savedRegistry, savedRoom } from "./objects.ts";

const owner = profile("test-owner");
const guest = profile("test-guest");
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    if (socket.readyState === WebSocket.OPEN) socket.close(1000);
  }
  await reset();
});

test("the whole path from an unpaired player to reconnect after its owner starts a room", async () => {
  expect(await speaker(owner)).toEqual({ isPaired: false, room: null });
  const { player, code } = await pairSpeaker(owner);
  expect(await speaker(owner)).toEqual({ isPaired: true, room: null });
  await refusal(await api("/api/pair", guest, { code }), 409, "wrong-code");

  const id = await start(owner);
  expect(await player.next()).toEqual({ type: "reconnect" });
  expect(await speaker(owner)).toEqual({ isPaired: true, room: id });
  expect(await start(owner)).toBe(id);
  expect(await speaker(guest)).toEqual({ isPaired: false, room: null });

  const saved = (await savedRoom(id)).record;
  const joinCode = saved?.room.code ?? "";
  await answer(await api("/api/join", guest, { code: typed(joinCode) }), 200, { room: id });
  expect((await savedRoom(id)).record?.room.members.members).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: owner.id, role: "owner" }),
      expect.objectContaining({ id: guest.id, role: "guest" }),
    ]),
  );

  await room(id).close(id);
  await refusal(await api("/api/join", guest, { code: joinCode }), 409, "no-such-room");
  await refusal(await api("/api/join", guest, { code: "222222" }), 409, "no-such-room");
});

test("a room started between routing and accepting is not missed", async () => {
  const credential = secret(1);
  const { player } = await pairSpeaker(owner, credential);
  let started: RoomId | undefined;
  const bindings = {
    ...env,
    REGISTRY: interceptFetch(env.REGISTRY, async (stub, request) => {
      started = await start(owner);
      return stub.fetch(request);
    }),
  };
  const returning = listen(await playerRequest(credential, {}, bindings));
  expect(started).toBeDefined();
  expect(await returning.next()).toEqual({ type: "reconnect" });
  expect(await player.next()).toEqual({ type: "reconnect" });
  expect(await player.closed).toBe(CLOSED.replaced);
});

test("the fifth wrong code blocks and the stored record contains no account ID", async () => {
  for (let i = 0; i < MAX_WRONG_PAIRING_CODES; i++) {
    await refusal(await api("/api/pair", guest, { code: "23456789" }), 409, "wrong-code");
  }
  await refusal(await api("/api/pair", guest, { code: "23456789" }), 429, "too-many-attempts");
  await refusal(await api("/api/pair", owner, { code: "23456789" }), 409, "wrong-code");

  const { record } = await savedRegistry();
  const key = await keyedHash("attempt", guest.id, env.SESSION_KEY);
  expect(record.registry.wrongPairingCodes.failures.some(([stored]) => stored === key)).toBe(true);
  expect(JSON.stringify(record).includes(guest.id)).toBe(false);
});

test("an unloaded Registry still knows who is online", async () => {
  const { player } = await pairSpeaker(owner);
  await evictDurableObject(registry());
  player.socket.send(KEEP_ALIVE.ask);
  expect(await player.raw()).toBe(KEEP_ALIVE.answer);
  await start(owner);
  expect(await player.next()).toEqual({ type: "reconnect" });
});

test("a second connection of one player replaces the first", async () => {
  const credential = secret(1);
  const other = await connect(secret(2));
  await offered(other);
  const first = await connect(credential);
  await offered(first);
  await evictDurableObject(registry());
  const second = await connect(credential);
  expect(await first.closed).toBe(CLOSED.replaced);
  await offered(second);

  other.socket.send(KEEP_ALIVE.ask);
  expect(await other.raw()).toBe(KEEP_ALIVE.answer);
});

test("the 51st unpaired player is refused while a paired one is accepted", async () => {
  const paired = secret(0);
  const { player } = await pairSpeaker(owner, paired);
  await player.close();
  const pending = [];
  for (let i = 1; i <= 50; i++) {
    const connected = await connect(secret(i));
    pending.push({ connected, code: await offered(connected) });
  }
  await evictDurableObject(registry());
  await refusal(await playerRequest(secret(51)), 503, "try-again");
  const returning = await connect(paired);
  expect(await returning.next()).toEqual({ type: "waiting" });

  const first = pending[0];
  if (first === undefined) throw new Error("Missing first waiting player");
  await answer(await api("/api/pair", guest, { code: first.code }), 200, {});
  expect(await first.connected.next()).toEqual({ type: "waiting" });
  await offered(await connect(secret(51)));
  await refusal(await playerRequest(secret(52)), 503, "try-again");
});

test("starting with the player offline says player-offline", async () => {
  await refusal(await api("/api/rooms", owner), 409, "no-player");
  const { player } = await pairSpeaker(owner);
  await player.close();
  await refusal(await api("/api/rooms", owner), 409, "player-offline");
  expect(await speaker(owner)).toEqual({ isPaired: true, room: null });
});

test("an old version sees the outdated close code", async () => {
  const response = await playerRequest(null, {
    [PLAYER_VERSION_HEADER]: String(PLAYER_VERSION - 1),
  });
  expect(await listen(response).closed).toBe(CLOSED.outdated);
  expect((await savedRegistry()).record.registry.pairings.waiting).toEqual([]);
});

test("a client's own x-verified header is ignored", async () => {
  const credential = secret(1);
  const { player } = await pairSpeaker(owner, credential, { "x-verified": "bogus" });
  const id = await start(owner);
  expect(await player.next()).toEqual({ type: "reconnect" });
  const pairing = (await savedRoom(id)).record?.pairing;
  const playerId = (await savedRegistry()).record.registry.pairings.paired[0]?.[1];

  let forwarded = false;
  const bindings = {
    ...env,
    ROOMS: interceptFetch(env.ROOMS, (stub, request) => {
      forwarded = true;
      expect(stub.id.equals(room(id).id)).toBe(true);
      expect([...request.headers.keys()].sort()).toEqual(["upgrade", "x-verified"]);
      const value: unknown = JSON.parse(
        decodeURIComponent(request.headers.get("x-verified") ?? ""),
      );
      expect(value).toEqual({ kind: "player", player: playerId, pairing });
      return stub.fetch(request);
    }),
  };
  const response = await playerRequest(
    credential,
    {
      "x-verified": "bogus",
      Cookie: await cookie(guest),
      "x-client-identity": "test-forgery",
    },
    bindings,
  );
  expect(forwarded).toBe(true);
  expect(response.status).toBe(501);
});

test("a bearer for a different player cannot take over a paired player's identity", async () => {
  const { player } = await pairSpeaker(owner);
  const id = await start(owner);
  expect(await player.next()).toEqual({ type: "reconnect" });
  const record = (await savedRegistry()).record;
  const forged = encodeURIComponent(
    JSON.stringify({
      player: record.registry.pairings.paired[0]?.[1],
      pairing: record.pairingIds[0]?.[1],
    }),
  );
  await offered(await connect(secret(2), { "x-verified": forged }));
  expect(await speaker(owner)).toEqual({ isPaired: true, room: id });
});

test("the Registry stores the SHA-256 of the original 32 bytes as lower-case hex", async () => {
  await offered(await connect(secret(0)));
  const { record } = await savedRegistry();
  const stored = record.registry.pairings.waiting[0]?.playerId;
  expect(stored).toBe("66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925");
  expect(JSON.stringify(record).includes(secret(0))).toBe(false);
});

test("player authentication refuses missing, malformed and noncanonical bearer credentials", async () => {
  const valid = secret(0);
  for (const authorization of [
    undefined,
    "Bearer",
    `Basic ${valid}`,
    `Bearer ${valid.slice(1)}`,
    `Bearer ${valid}=`,
    `Bearer ${valid.slice(0, -1)}+`,
    `Bearer ${valid.slice(0, -1)}B`,
  ]) {
    const headers = authorization === undefined ? {} : { Authorization: authorization };
    const response = await playerRequest(null, { ...headers, "x-verified": "bogus" });
    expect(response.status).toBe(401);
    expect(response.webSocket).toBeNull();
  }
  expect((await savedRegistry()).record.registry.pairings.waiting).toEqual([]);
});

const routes = ["/api/speaker", "/api/pair", "/api/rooms", "/api/join"] as const;
type ApiRoute = (typeof routes)[number];

test.each(routes)("%s requires a valid current session", async (path) => {
  const signed = await cookie(owner);
  const last = signed.at(-1);
  const forged = signed.slice(0, -1) + (last === "A" ? "Q" : "A");
  for (const value of [null, forged, await cookie(owner, Date.now() - 1)]) {
    expect(
      (await api(path, null, { code: "ABCDEFGH" }, value === null ? {} : { Cookie: value })).status,
    ).toBe(401);
  }
});

test.each(["/api/pair", "/api/rooms", "/api/join"] as const)(
  "%s requires our exact Origin even with a valid session",
  async (path) => {
    for (const origin of ["", "null", `${env.PUBLIC_URL}.invalid.example`]) {
      expect((await api(path, owner, { code: "?" }, { Origin: origin })).status).toBe(403);
    }
  },
);

test("pair, start and join use only the session's account and profile", async () => {
  const player = await connect(secret(1));
  const code = await offered(player);
  const spoof = { by: owner.id, attemptKey: "client-key", profile: owner };
  await answer(await api("/api/pair", guest, { ...spoof, code }), 200, {});
  expect(await player.next()).toEqual({ type: "waiting" });
  expect(await speaker(owner)).toEqual({ isPaired: false, room: null });
  await refusal(await api("/api/rooms", owner, { profile: guest }), 409, "no-player");
  const id = await start(guest);
  const { record } = await savedRoom(id);
  await answer(
    await api("/api/join", owner, {
      profile: guest,
      code: record?.room.code,
    }),
    200,
    { room: id },
  );
  expect((await savedRoom(id)).record?.room.members.members).toContainEqual(
    expect.objectContaining({ id: owner.id, role: "guest" }),
  );
});

test.each([
  ["/api/pair", "wrong-code", "23456789", MAX_WRONG_PAIRING_CODES],
  ["/api/join", "no-such-room", "234567", MAX_WRONG_ROOM_CODES],
] as const)(
  "%s distinguishes invalid JSON from unparseable codes and limits only genuine guesses",
  async (path, reason, validGuess, limit) => {
    for (const body of ["{", "null", "{}", '{"code":2}']) {
      const response = await worker.fetch(
        new Request(`${env.PUBLIC_URL}${path}`, {
          method: "POST",
          body,
          headers: { Cookie: await cookie(guest), Origin: env.PUBLIC_URL },
        }),
        env,
      );
      expect(response.status).toBe(400);
    }
    for (let i = 0; i <= limit; i++) {
      await refusal(await api(path, guest, { code: "?" }), 409, reason);
    }
    const counter = path === "/api/pair" ? "wrongPairingCodes" : "wrongRoomCodes";
    expect((await savedRegistry()).record.registry[counter].failures).toEqual([]);
    const key = await keyedHash("attempt", guest.id, env.SESSION_KEY);
    for (let i = 0; i < limit; i++) {
      await refusal(
        await api(path, guest, { code: validGuess, attemptKey: `ignored-${i}` }),
        409,
        reason,
      );
    }
    await refusal(await api(path, guest, { code: validGuess }), 429, "too-many-attempts");
    await refusal(await api(path, guest, { code: "?" }), 409, reason);
    const { record } = await savedRegistry();
    expect(record.registry[counter].failures.some(([stored]) => stored === key)).toBe(true);
    expect(JSON.stringify(record).includes(guest.id)).toBe(false);
  },
);

test("new-code uses the connection's player, renews its offer and tells a paired player to wait", async () => {
  const player = await connect(secret(1));
  const first = await offered(player);
  await evictDurableObject(registry());
  player.socket.send(JSON.stringify({ type: "new-code", player: "test-fake-player" }));
  const second = await offered(player);
  expect(second === first).toBe(false);
  await refusal(await api("/api/pair", owner, { code: first }), 409, "wrong-code");
  await answer(await api("/api/pair", owner, { code: second }), 200, {});
  expect(await player.next()).toEqual({ type: "waiting" });

  player.socket.send(JSON.stringify({ type: "new-code" }));
  expect(await player.next()).toEqual({ type: "waiting" });
  await start(owner);
  expect(await player.next()).toEqual({ type: "reconnect" });
});

test("a rejected Registry call returns only try-again", async () => {
  const namespace = new Proxy(env.REGISTRY, {
    get(target, key) {
      if (key === "get") {
        return (id: DurableObjectId) =>
          new Proxy(target.get(id), {
            get() {
              return async () => {
                throw new Error("private failure detail");
              };
            },
          });
      }
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const bindings = { ...env, REGISTRY: namespace };
  await refusal(await playerRequest(secret(1), {}, bindings), 503, "try-again");
  for (const path of routes) {
    const code = path === "/api/pair" ? "23456789" : "234567";
    await refusal(await api(path, owner, { code }, {}, bindings), 503, "try-again");
  }
});

function secret(n: number): string {
  const bytes = new Uint8Array(32);
  bytes[0] = n;
  return base64Url(bytes);
}

function playerRequest(credential: string | null, extra: HeadersInit = {}, bindings = env) {
  const headers = new Headers({
    Upgrade: "websocket",
    [PLAYER_VERSION_HEADER]: String(PLAYER_VERSION),
  });
  if (credential !== null) headers.set("Authorization", `Bearer ${credential}`);
  for (const [key, value] of new Headers(extra)) headers.set(key, value);
  return worker.fetch(new Request(`${env.PUBLIC_URL}/api/player`, { headers }), bindings);
}

async function connect(credential: string, headers?: HeadersInit) {
  return listen(await playerRequest(credential, headers));
}

function listen(response: Response) {
  expect(response.status).toBe(101);
  const socket = response.webSocket;
  if (socket === null) throw new Error("No player socket");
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
      if (closeCode !== undefined) throw new Error(`Player socket closed with ${closeCode}`);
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
    next: async () => parseMessage(ToPlayer, await raw()),
    close: async () => {
      socket.close(1000);
      await closed;
    },
  };
}

async function offered(player: ReturnType<typeof listen>) {
  const message = await player.next();
  expect(message?.type).toBe("pairing-code");
  if (message?.type !== "pairing-code") throw new Error("No pairing code");
  expect(message.expiresAt).toBeGreaterThan(Date.now() + PAIRING_CODE_LIFETIME_MS - 30_000);
  return message.code;
}

async function pairSpeaker(by: Profile, credential = secret(1), headers?: HeadersInit) {
  const player = await connect(credential, headers);
  const code = await offered(player);
  await answer(await api("/api/pair", by, { code: typed(code) }), 200, {});
  expect(await player.next()).toEqual({ type: "waiting" });
  return { player, code };
}

function typed(code: string) {
  return ` ${code.slice(0, 2)}-${code.slice(2).toLowerCase()} `;
}

async function cookie(by: Profile, expiresAt = Date.now() + 60_000): Promise<string> {
  return (await sessionCookie({ profile: by, expiresAt }, env.SESSION_KEY)).split(";")[0] ?? "";
}

async function api(
  path: ApiRoute,
  by: Profile | null,
  body?: object,
  extra: HeadersInit = {},
  bindings = env,
) {
  const headers = new Headers({ Origin: env.PUBLIC_URL });
  if (by !== null) headers.set("Cookie", await cookie(by));
  for (const [key, value] of new Headers(extra)) headers.set(key, value);
  const init: RequestInit = { method: path === "/api/speaker" ? "GET" : "POST", headers };
  if (init.method === "POST" && body !== undefined) {
    headers.set("Content-Type", "application/json");
    init.body = JSON.stringify(body);
  }
  return worker.fetch(new Request(`${env.PUBLIC_URL}${path}`, init), bindings);
}

async function answer(response: Response, status: number, payload: object) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual(payload);
}

function refusal(response: Response, status: number, refused: string) {
  return answer(response, status, { refused });
}

async function speaker(by: Profile): Promise<unknown> {
  const response = await api("/api/speaker", by);
  expect(response.status).toBe(200);
  return response.json();
}

async function start(by: Profile): Promise<RoomId> {
  const response = await api("/api/rooms", by);
  expect(response.status).toBe(200);
  const value: unknown = await response.json();
  if (
    typeof value !== "object" ||
    value === null ||
    !("room" in value) ||
    typeof value.room !== "string"
  ) {
    throw new Error("No room in start response");
  }
  return roomId(value.room);
}

function interceptFetch<O extends Rpc.DurableObjectBranded>(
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
