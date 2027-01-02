import {
  type ConnectionId,
  connectionId,
  type PairingId,
  type PlayerId,
  pairingId,
  personId,
  playerId,
  type RoomId,
} from "@lmq/core/domain/ids.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import type { Connection, Connections, Delivery } from "@lmq/core/ports/connections.ts";
import type { RoomMessage } from "@lmq/core/usecases/messages.ts";
import { CLOSED, KEEP_ALIVE } from "@lmq/protocol/connection.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";
import type { ToPlayer } from "@lmq/protocol/to-player.ts";
import * as v from "valibot";

export const MESSAGE_BYTES = 32 * 1024;

const profileShape = v.object({
  id: v.pipe(v.string(), v.transform(personId)),
  name: v.string(),
  picture: v.nullable(v.string()),
});
const pageAttachment = v.object({
  kind: v.literal("page"),
  connection: v.pipe(v.string(), v.transform(connectionId)),
  profile: profileShape,
  expiresAt: v.number(),
});
const playerAttachment = v.object({
  kind: v.literal("player"),
  connection: v.pipe(v.string(), v.transform(connectionId)),
  player: v.pipe(v.string(), v.transform(playerId)),
  pairing: v.pipe(v.string(), v.transform(pairingId)),
  hasSaidHello: v.boolean(),
  turn: v.optional(v.number(), 1), // the one it was let into; missing in a socket from before turns
});

export type PageSocket = v.InferOutput<typeof pageAttachment>;
export type PlayerSocket = v.InferOutput<typeof playerAttachment>;
export type RoomAttachment = PageSocket | PlayerSocket;

export class RoomSockets implements Connections {
  readonly #state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.#state = state;
    state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(KEEP_ALIVE.ask, KEEP_ALIVE.answer),
    );
  }

  inRoom(_room: RoomId): readonly Connection[] {
    return this.#open("page").flatMap((socket) => {
      const page = attachment(socket);
      return page?.kind === "page" ? [{ id: page.connection, person: page.profile.id }] : [];
    });
  }

  delivery(): Delivery<RoomMessage> {
    return {
      send: (to, message) => {
        this.deliver(to, message);
        return Promise.resolve();
      },
    };
  }

  acceptPage(
    profile: Profile,
    expiresAt: number,
  ): { client: WebSocket; server: WebSocket; page: PageSocket } {
    const page: PageSocket = {
      kind: "page",
      connection: connectionId(crypto.randomUUID()),
      profile,
      expiresAt,
    };
    return { ...this.#accept("page"), page };
  }

  acceptPlayer(
    player: PlayerId,
    pairing: PairingId,
    turn: number,
  ): { client: WebSocket; server: WebSocket; held: PlayerSocket } {
    const held: PlayerSocket = {
      kind: "player",
      connection: connectionId(crypto.randomUUID()),
      player,
      pairing,
      hasSaidHello: false,
      turn,
    };
    return { ...this.#accept("player"), held };
  }

  of(socket: WebSocket): RoomAttachment | null {
    return attachment(socket);
  }

  markHello(socket: WebSocket, held: PlayerSocket): void {
    socket.serializeAttachment({ ...held, hasSaidHello: true });
  }

  hasPlayer(connection: ConnectionId): boolean {
    return this.#open("player").some((socket) => {
      const held = attachment(socket);
      return held?.kind === "player" && held.hasSaidHello && held.connection === connection;
    });
  }

  replaceOthers(player: PlayerId, keep: WebSocket): void {
    for (const socket of this.#open("player")) {
      const held = attachment(socket);
      if (held?.kind === "player" && held.player === player && socket !== keep) {
        socket.close(CLOSED.replaced, "replaced");
      }
    }
  }

  deliver(to: ConnectionId, message: RoomMessage): void {
    if (message.type === "screen") return;
    const socket = this.#socket(to);
    if (socket === null) return;
    const held = attachment(socket);
    // Else a tab left open would show a shared computer's next user what happens in the room.
    if (held?.kind === "page" && Date.now() >= held.expiresAt) {
      socket.close(CLOSED.sessionOver, "session-over");
      return;
    }
    tell(socket, message);
    if (message.type === "room-ended") socket.close(CLOSED.roomEnded, "room-ended");
  }

  sendAway(): void {
    for (const socket of this.#state.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      tell(socket, { type: "room-ended" });
      socket.close(CLOSED.roomEnded, "room-ended");
    }
  }

  tellPage(socket: WebSocket, message: ToPage): void {
    tell(socket, message);
  }

  tellPlayer(socket: WebSocket, message: ToPlayer): void {
    tell(socket, message);
  }

  #accept(tag: "page" | "player"): { client: WebSocket; server: WebSocket } {
    const { 0: client, 1: server } = new WebSocketPair();
    this.#state.acceptWebSocket(server, [tag]);
    return { client, server };
  }

  #open(tag: "page" | "player"): WebSocket[] {
    return this.#state.getWebSockets(tag).filter((socket) => socket.readyState === WebSocket.OPEN);
  }

  #socket(to: ConnectionId): WebSocket | null {
    for (const socket of this.#state.getWebSockets()) {
      const held = attachment(socket);
      if (held !== null && held.connection === to && socket.readyState === WebSocket.OPEN) {
        return socket;
      }
    }
    return null;
  }
}

export function tooBig(data: string | ArrayBuffer): boolean {
  const size = typeof data === "string" ? new TextEncoder().encode(data).length : data.byteLength;
  return size > MESSAGE_BYTES;
}

export function tell(socket: WebSocket, message: ToPage | ToPlayer | RoomMessage): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // A lost notification is recovered on reconnect.
  }
}

function attachment(socket: WebSocket): RoomAttachment | null {
  const value: unknown = socket.deserializeAttachment();
  const page = v.safeParse(pageAttachment, value);
  if (page.success) return page.output;
  const player = v.safeParse(playerAttachment, value);
  return player.success ? player.output : null;
}
