import {
  type PairingId,
  type PlayerId,
  pairingId,
  personId,
  playerId,
} from "@lmq/core/domain/ids.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import * as v from "valibot";
import type { Session } from "./session.ts";
import { fromBase64Url } from "./signed-value.ts";

const verifiedHeader = "x-verified";
const playerIdShape = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/), v.transform(playerId));
const pairingShape = v.pipe(v.string(), v.minLength(1), v.transform(pairingId));
const waitingIdentity = v.strictObject({ kind: v.literal("player"), player: playerIdShape });
const roomPlayerIdentity = v.object({
  kind: v.literal("player"),
  player: playerIdShape,
  pairing: pairingShape,
});
const pageIdentity = v.object({
  kind: v.literal("page"),
  profile: v.object({
    id: v.pipe(v.string(), v.minLength(1), v.transform(personId)),
    name: v.string(),
    picture: v.nullable(v.string()),
  }),
  expiresAt: v.number(),
  deliberate: v.boolean(),
});

export type PageIdentity = {
  readonly kind: "page";
  readonly profile: Profile;
  readonly expiresAt: number;
  readonly deliberate: boolean;
};
export type RoomPlayerIdentity = {
  readonly kind: "player";
  readonly player: PlayerId;
  readonly pairing: PairingId;
};

class InvalidPlayerSecret extends Error {}

export async function playerIdOf(secret: string): Promise<PlayerId> {
  const bytes = secret.length === 43 ? fromBase64Url(secret) : null;
  if (bytes === null) throw new InvalidPlayerSecret("Invalid player secret");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return playerId(
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}

export async function readPlayerId(request: Request): Promise<PlayerId | null> {
  const secret = /^Bearer (.+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (secret === undefined) return null;
  try {
    return await playerIdOf(secret);
  } catch (error) {
    if (error instanceof InvalidPlayerSecret) return null;
    throw error;
  }
}

export function isWebSocket(request: Request): boolean {
  return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

export function playerForward(url: string, player: PlayerId, pairing?: PairingId): Request {
  // The receiving object gets only the identity verified by the Worker.
  const identity = { kind: "player", player, pairing };
  return new Request(url, {
    headers: {
      Upgrade: "websocket",
      [verifiedHeader]: encodeURIComponent(JSON.stringify(identity)),
    },
  });
}

export function pageForward(url: string, session: Session, deliberate: boolean): Request {
  // The receiving object gets only the identity verified by the Worker.
  const identity = {
    kind: "page",
    profile: session.profile,
    expiresAt: session.expiresAt,
    deliberate,
  };
  return new Request(url, {
    headers: {
      Upgrade: "websocket",
      [verifiedHeader]: encodeURIComponent(JSON.stringify(identity)),
    },
  });
}

export function readWaitingPlayer(request: Request): PlayerId | null {
  const header = request.headers.get(verifiedHeader);
  if (header === null) return null;
  try {
    return parseMessage(waitingIdentity, decodeURIComponent(header))?.player ?? null;
  } catch {
    return null;
  }
}

export function readRoomCaller(request: Request): PageIdentity | RoomPlayerIdentity | null {
  const header = request.headers.get(verifiedHeader);
  if (header === null) return null;
  try {
    const text = decodeURIComponent(header);
    return parseMessage(pageIdentity, text) ?? parseMessage(roomPlayerIdentity, text);
  } catch {
    return null;
  }
}
