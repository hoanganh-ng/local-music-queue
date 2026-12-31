import { parseCode } from "@lmq/core/domain/code.ts";
import { attemptKey, type RoomId } from "@lmq/core/domain/ids.ts";
import { PAIRING_CODE_LENGTH, ROOM_CODE_LENGTH } from "@lmq/core/domain/limits.ts";
import type { Outcome } from "@lmq/core/domain/outcome.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import * as v from "valibot";
import { keyedHash, readSession } from "./session.ts";

const typedCode = v.object({ code: v.string() });

export function registryOf(env: Env) {
  return env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
}

export async function roomEntry(
  request: Request,
  env: Env,
  action: "speaker" | "pair" | "start" | "join",
): Promise<Response> {
  const session = await readSession(request, env.SESSION_KEY, Date.now());
  if (session === null) return new Response(null, { status: 401 });
  const { profile } = session;

  if (action === "speaker") {
    const answer = await registryOf(env).speakerOf(profile.id);
    return Response.json(answer, { headers: { "Cache-Control": "no-store" } });
  }
  if (action === "start") return respond(await registryOf(env).start(profile));

  const body = parseMessage(typedCode, await request.text());
  if (body === null) return new Response(null, { status: 400 });
  const code = parseCode(body.code, action === "pair" ? PAIRING_CODE_LENGTH : ROOM_CODE_LENGTH);
  if (code === null) return refuse(action === "pair" ? "wrong-code" : "no-such-room", 409);
  const key = attemptKey(await keyedHash("attempt", profile.id, env.SESSION_KEY));
  const registry = registryOf(env);
  return action === "pair"
    ? respond(await registry.pair({ by: profile.id, code, attemptKey: key }))
    : respond(await registry.join({ profile, code, attemptKey: key }));
}

function respond(result: Outcome<string, { readonly room?: RoomId }>): Response {
  if (!result.ok) return refuse(result.reason, result.reason === "too-many-attempts" ? 429 : 409);
  return Response.json(result.room === undefined ? {} : { room: result.room });
}

function refuse(refused: string, status: number): Response {
  return Response.json({ refused }, { status });
}
