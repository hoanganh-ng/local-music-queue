import { CLOSED, PLAYER_VERSION, PLAYER_VERSION_HEADER } from "@lmq/protocol/connection.ts";
import { finishGoogleSignIn, startGoogleSignIn } from "./google-sign-in.ts";
import { isWebSocket, pageForward, playerForward, readPlayerId } from "./player-identity.ts";
import { registryOf, roomEntry } from "./room-entry.ts";
import { clearSessionCookie, keyedHash, readSession } from "./session.ts";

export { RegistryObject } from "./registry-object.ts";
export { RoomObject } from "./room-object.ts";

export function isFromOurPages(request: Request, publicUrl: string): boolean {
  return request.headers.get("Origin") === publicUrl;
}

// biome-ignore lint/style/noDefaultExport: Cloudflare calls the default export for HTTP.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "POST" && !isFromOurPages(request, env.PUBLIC_URL)) {
      return new Response(null, { status: 403 });
    }
    const { pathname, searchParams } = new URL(request.url);
    switch (`${request.method} ${pathname}`) {
      case "GET /auth/google/start":
        return startGoogleSignIn(searchParams.get("return"), env);
      case "GET /auth/google/callback":
        return finishGoogleSignIn(request, searchParams, env);
      case "POST /auth/sign-out":
        return new Response(null, { status: 204, headers: { "Set-Cookie": clearSessionCookie() } });
      case "GET /api/me":
        return readMe(request, env.SESSION_KEY);
      case "GET /api/speaker":
        return orTryAgain(() => roomEntry(request, env, "speaker"));
      case "POST /api/pair":
        return orTryAgain(() => roomEntry(request, env, "pair"));
      case "GET /api/speakers":
        return orTryAgain(() => roomEntry(request, env, "speakers"));
      case "POST /api/name-speaker":
        return orTryAgain(() => roomEntry(request, env, "name"));
      case "POST /api/unpair-player":
        return orTryAgain(() => roomEntry(request, env, "unpair"));
      case "POST /api/rooms":
        return orTryAgain(() => roomEntry(request, env, "start"));
      case "POST /api/join":
        return orTryAgain(() => roomEntry(request, env, "join"));
      case "GET /api/player":
        return orTryAgain(() => connectPlayer(request, env));
      default: {
        const page = /^\/api\/rooms\/([^/]+)\/page$/.exec(pathname);
        if (request.method === "GET" && page !== null) {
          return orTryAgain(() => connectPage(request, env, page[1] ?? ""));
        }
        return new Response(null, { status: 404 });
      }
    }
  },
};

async function connectPage(request: Request, env: Env, room: string): Promise<Response> {
  if (!isWebSocket(request)) return new Response(null, { status: 426 });
  if (!isFromOurPages(request, env.PUBLIC_URL)) return new Response(null, { status: 403 });
  const session = await readSession(request, env.SESSION_KEY, Date.now());
  if (session === null) return new Response(null, { status: 401 });
  const deliberate = new URL(request.url).searchParams.get("deliberate") === "1";
  const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
  return stub.fetch(pageForward(request.url, session, deliberate));
}

async function connectPlayer(request: Request, env: Env): Promise<Response> {
  if (!isWebSocket(request)) return new Response(null, { status: 426 });
  if (request.headers.get(PLAYER_VERSION_HEADER) !== String(PLAYER_VERSION)) {
    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    server.close(CLOSED.outdated, "outdated");
    return new Response(null, { status: 101, webSocket: client });
  }
  const player = await readPlayerId(request);
  if (player === null) return new Response(null, { status: 401 });

  const registry = registryOf(env);
  const route = await registry.route(player);
  if (typeof route === "string") return registry.fetch(playerForward(request.url, player));
  const room = env.ROOMS.get(env.ROOMS.idFromName(route.room));
  return room.fetch(playerForward(request.url, player, route.pairing));
}

async function orTryAgain(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch {
    return Response.json({ refused: "try-again" }, { status: 503 });
  }
}

async function readMe(request: Request, key: string): Promise<Response> {
  const session = await readSession(request, key, Date.now());
  const headers = { "Cache-Control": "no-store" };
  if (session === null) return new Response(null, { status: 401, headers });
  const { profile, expiresAt } = session;
  const who = await keyedHash("who", profile.id, key);
  return Response.json({ name: profile.name, who, expiresAt }, { headers });
}
