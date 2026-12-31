import { finishGoogleSignIn, startGoogleSignIn } from "./google-sign-in.ts";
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
      default:
        return new Response(null, { status: 404 });
    }
  },
};

async function readMe(request: Request, key: string): Promise<Response> {
  const session = await readSession(request, key, Date.now());
  const headers = { "Cache-Control": "no-store" };
  if (session === null) return new Response(null, { status: 401, headers });
  const { profile, expiresAt } = session;
  const who = await keyedHash("who", profile.id, key);
  return Response.json({ name: profile.name, who, expiresAt }, { headers });
}
