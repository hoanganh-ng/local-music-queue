import { parseCode } from "@lmq/core/domain/code.ts";
import {
  attemptKey,
  type PairingId,
  pairingId,
  type RoomId,
  roomId,
} from "@lmq/core/domain/ids.ts";
import { PAIRING_CODE_LENGTH, ROOM_CODE_LENGTH } from "@lmq/core/domain/limits.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import type { Outcome } from "@lmq/core/domain/outcome.ts";
import { parsePlayerName } from "@lmq/core/domain/player-name.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import { sequence } from "@lmq/protocol/fields.ts";
import * as v from "valibot";
import { NAME_REQUEST_MAX } from "./limits.ts";
import { keyedHash, readSession } from "./session.ts";

const typedCode = v.object({ code: v.string() });
const pairing = v.pipe(v.string(), v.transform(pairingId));
// All required, so that a page from before rooms could sleep is refused and ends nothing.
const seenRoom = v.object({ id: v.pipe(v.string(), v.transform(roomId)), turn: sequence });
const roomOrNone = v.nullable(seenRoom);
const unpairBody = v.object({ pairing, room: roomOrNone });
const startBody = v.object({ pairing, wakes: roomOrNone, sleeps: roomOrNone });
const nameBody = v.object({ pairing, name: v.pipe(v.string(), v.maxLength(NAME_REQUEST_MAX)) });

type Action = "speakers" | "pair" | "start" | "join" | "name" | "unpair";

export function registryOf(env: Env) {
  return env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
}

export async function roomEntry(request: Request, env: Env, action: Action): Promise<Response> {
  const session = await readSession(request, env.SESSION_KEY, Date.now());
  if (session === null) return new Response(null, { status: 401 });
  const { profile } = session;

  switch (action) {
    case "speakers": {
      const speakers = await registryOf(env).speakersOf(profile.id);
      return Response.json({ speakers }, { headers: { "Cache-Control": "no-store" } });
    }
    case "pair":
    case "join":
      return enterCode(request, env, profile, action);
    case "start": {
      const wanted = parseMessage(startBody, await request.text());
      return wanted === null
        ? badRequest()
        : respond(await registryOf(env).startOrWake(profile, wanted));
    }
    case "name":
      return nameSpeaker(request, env, profile);
    case "unpair": {
      // Body IDs are only compared with what is stored; the session names the person.
      const seen = parseMessage(unpairBody, await request.text());
      return seen === null
        ? badRequest()
        : respond(await registryOf(env).unpairSpeaker(profile.id, seen));
    }
  }
}

async function nameSpeaker(request: Request, env: Env, by: Profile): Promise<Response> {
  const body = parseMessage(nameBody, await request.text());
  if (body === null) return badRequest();
  const parsed = parsePlayerName(body.name);
  if (!parsed.ok) return refuse(parsed.reason, 409);
  return respond(await registryOf(env).nameSpeaker(by.id, body.pairing, parsed.name));
}

async function enterCode(
  request: Request,
  env: Env,
  profile: Profile,
  action: "pair" | "join",
): Promise<Response> {
  const body = parseMessage(typedCode, await request.text());
  if (body === null) return badRequest();
  const code = parseCode(body.code, action === "pair" ? PAIRING_CODE_LENGTH : ROOM_CODE_LENGTH);
  if (code === null) return refuse(action === "pair" ? "wrong-code" : "no-such-room", 409);
  const key = attemptKey(await keyedHash("attempt", profile.id, env.SESSION_KEY));
  const registry = registryOf(env);
  return action === "pair"
    ? respond(await registry.pair({ by: profile.id, code, attemptKey: key }))
    : respond(await registry.join({ profile, code, attemptKey: key }));
}

type Answer = { readonly room?: RoomId; readonly pairing?: PairingId };

function respond(result: Outcome<string, Answer>): Response {
  if (!result.ok) return refuse(result.reason, result.reason === "too-many-attempts" ? 429 : 409);
  const { room, pairing } = result; // JSON leaves out what is undefined
  return Response.json({ room, pairing });
}

function refuse(refused: string, status: number): Response {
  return Response.json({ refused }, { status });
}

function badRequest(): Response {
  return new Response(null, { status: 400 });
}
