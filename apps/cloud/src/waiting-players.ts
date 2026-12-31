import type { Code } from "@lmq/core/domain/code.ts";
import { type PlayerId, playerId } from "@lmq/core/domain/ids.ts";
import type { Players } from "@lmq/core/ports/players.ts";
import { CLOSED, KEEP_ALIVE } from "@lmq/protocol/connection.ts";
import type { ToPlayer } from "@lmq/protocol/to-player.ts";
import * as v from "valibot";
import { NEW_CODE_EARLY_MS, UNPAIRED_PLAYERS_WAITING } from "./limits.ts";

const attachmentShape = v.object({
  player: v.pipe(v.string(), v.transform(playerId)),
  unpaired: v.boolean(),
  code: v.nullable(v.string()),
  expiresAt: v.nullable(v.number()),
});

export class WaitingPlayers implements Players {
  readonly #state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.#state = state;
    state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(KEEP_ALIVE.ask, KEEP_ALIVE.answer),
    );
  }

  accept(player: PlayerId, unpaired: boolean): { client: WebSocket; server: WebSocket } | null {
    if (unpaired && this.#atCapacity(player)) return null;
    const older = this.#open(player);
    const { 0: client, 1: server } = new WebSocketPair();
    this.#state.acceptWebSocket(server, [player]);
    server.serializeAttachment({ player, unpaired, code: null, expiresAt: null });
    for (const socket of older) socket.close(CLOSED.replaced, "replaced");
    return { client, server };
  }

  isOnline(player: PlayerId): boolean {
    return this.#open(player).length > 0;
  }

  async send(player: PlayerId): Promise<void> {
    for (const socket of this.#open(player)) this.tell(socket, { type: "reconnect" });
  }

  offer(socket: WebSocket, player: PlayerId, offer: { code: Code; expiresAt: number }): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    const { code, expiresAt } = offer;
    socket.serializeAttachment({ player, unpaired: true, code, expiresAt });
    this.tell(socket, { type: "pairing-code", code, expiresAt });
  }

  ready(socket: WebSocket, player: PlayerId, type: "waiting" | "reconnect"): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.serializeAttachment({ player, unpaired: false, code: null, expiresAt: null });
    this.tell(socket, { type });
  }

  paired(code: Code): void {
    for (const socket of this.#open()) {
      const shown = attachment(socket);
      if (shown?.code === code) this.ready(socket, shown.player, "waiting");
    }
  }

  /** Every new code writes a row, so nobody gets one while the last is still good. */
  needsCode(socket: WebSocket, now: number): boolean {
    const expiresAt = attachment(socket)?.expiresAt ?? null;
    return expiresAt === null || expiresAt - now <= NEW_CODE_EARLY_MS;
  }

  playerOf(socket: WebSocket): PlayerId | null {
    if (socket.readyState !== WebSocket.OPEN) return null;
    return attachment(socket)?.player ?? null;
  }

  tell(socket: WebSocket, message: ToPlayer): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // A lost notification is recovered on reconnect.
    }
  }

  #open(player?: PlayerId): WebSocket[] {
    return this.#state
      .getWebSockets(player)
      .filter((socket) => socket.readyState === WebSocket.OPEN);
  }

  #atCapacity(player: PlayerId): boolean {
    return (
      this.#open().filter((socket) => {
        const waiting = attachment(socket);
        return waiting?.unpaired && waiting.player !== player;
      }).length >= UNPAIRED_PLAYERS_WAITING
    );
  }
}

function attachment(socket: WebSocket): v.InferOutput<typeof attachmentShape> | null {
  const value: unknown = socket.deserializeAttachment();
  const parsed = v.safeParse(attachmentShape, value);
  return parsed.success ? parsed.output : null;
}
