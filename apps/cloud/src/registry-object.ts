import { DurableObject } from "cloudflare:workers";
import type { PairingId, PersonId, PlayerId, RoomId } from "@lmq/core/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "@lmq/core/domain/limits.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import type { Seen } from "@lmq/core/domain/open-rooms.ts";
import type { PlayerName } from "@lmq/core/domain/player-name.ts";
import type { RegistrySteps } from "@lmq/core/ports/registry-steps.ts";
import { type Join, joinRoom } from "@lmq/core/usecases/join-room.ts";
import type { RegistryDeps } from "@lmq/core/usecases/messages.ts";
import { namePlayer } from "@lmq/core/usecases/name-player.ts";
import { offerPairingCode } from "@lmq/core/usecases/offer-pairing-code.ts";
import { type Claim, pairPlayer } from "@lmq/core/usecases/pair-player.ts";
import { readSpeakers, type Speaker } from "@lmq/core/usecases/read-speakers.ts";
import { releasePlace } from "@lmq/core/usecases/release-place.ts";
import { routePlayer } from "@lmq/core/usecases/route-player.ts";
import { sleepPlace } from "@lmq/core/usecases/sleep-place.ts";
import { startRoom, type Wanted } from "@lmq/core/usecases/start-room.ts";
import { type Confirmed, unpairPlayer } from "@lmq/core/usecases/unpair-player.ts";
import { wakeRegistry } from "@lmq/core/usecases/wake-registry.ts";
import { CLOSED, parseMessage } from "@lmq/protocol/connection.ts";
import { FromPlayer } from "@lmq/protocol/from-player.ts";
import { isWebSocket, readWaitingPlayer } from "./player-identity.ts";
import { createRegistryStorage } from "./registry-storage.ts";
import { tooBig } from "./room-sockets.ts";
import { WaitingPlayers } from "./waiting-players.ts";

export class RegistryObject extends DurableObject implements RegistrySteps {
  readonly #registry = createRegistryStorage(this.ctx.storage);
  readonly #waiting = new WaitingPlayers(this.ctx);

  speakersOf(person: PersonId): Promise<readonly Speaker[]> {
    return readSpeakers(this.#deps(), person);
  }

  async pair(claim: Claim) {
    const result = await pairPlayer(this.#deps(), claim);
    if (result.ok) this.#waiting.paired(claim.code);
    return result;
  }

  nameSpeaker(by: PersonId, pairing: PairingId, name: PlayerName | null) {
    return namePlayer(this.#deps(), by, pairing, name);
  }

  /** Renamed with what it takes, so that a Worker of the version before cannot ask in its way. */
  unpairSpeaker(by: PersonId, seen: Confirmed) {
    return unpairPlayer(this.#deps(), by, seen);
  }

  startOrWake(profile: Profile, wanted: Wanted) {
    return startRoom(this.#deps(), profile, wanted);
  }

  join(request: Join) {
    return joinRoom(this.#deps(), request);
  }

  route(player: PlayerId) {
    return routePlayer(this.#deps(), player);
  }

  override async fetch(request: Request): Promise<Response> {
    if (!isWebSocket(request)) return new Response(null, { status: 426 });
    const player = readWaitingPlayer(request);
    if (player === null) return new Response(null, { status: 401 });

    // Pairing may have changed since the Worker checked. Count the socket as it is accepted.
    const unpaired = this.#registry
      .load()
      .registry.pairings.paired.every(({ playerId }) => playerId !== player);
    const sockets = this.#waiting.accept(player, unpaired);
    if (sockets === null) return Response.json({ refused: "try-again" }, { status: 503 });

    try {
      const route = await this.route(player);
      if (route === "unpaired") await this.#offerCode(sockets.server, player);
      else this.#waiting.ready(sockets.server, player, route === "wait" ? "waiting" : "reconnect");
    } catch (error) {
      if (sockets.server.readyState === WebSocket.OPEN) sockets.server.close(1011);
      throw error;
    }
    return new Response(null, { status: 101, webSocket: sockets.client });
  }

  override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const player = this.#waiting.playerOf(socket);
    if (player === null) return;
    const message =
      typeof data === "string" && !tooBig(data) ? parseMessage(FromPlayer, data) : null;
    // Anyone can connect here without signing in, so nothing else may keep this object awake.
    if (message?.type !== "new-code" || !this.#waiting.needsCode(socket, Date.now())) {
      socket.close(CLOSED.badMessage, "bad-message");
      return;
    }
    try {
      await this.#offerCode(socket, player);
    } catch {
      // The code was not saved. The player connects again and gets one then.
      socket.close(1011);
    }
  }

  override webSocketClose(socket: WebSocket): void {
    // Without an answer the player waits ten seconds before its connection counts as closed.
    socket.close();
  }

  releasePlace(id: RoomId): Promise<void> {
    return releasePlace(this.#deps(), id);
  }

  sleepPlace(asleep: Seen): Promise<boolean> {
    return sleepPlace(this.#deps(), asleep);
  }

  override async alarm(): Promise<void> {
    // Cloudflare takes the current alarm before running it.
    this.#registry.forgetAlarm();
    try {
      await wakeRegistry(this.#deps());
    } catch {
      this.#registry.forgetAlarm();
      await this.ctx.storage.setAlarm(Date.now() + CLEANUP_RETRY_MS);
    }
  }

  async #offerCode(socket: WebSocket, player: PlayerId): Promise<void> {
    if (socket.readyState !== WebSocket.OPEN) return;
    const offer = await offerPairingCode(this.#deps(), player);
    if (offer.ok) this.#waiting.offer(socket, player, offer);
    else if (offer.reason === "already-paired") this.#waiting.ready(socket, player, "waiting");
    else if (socket.readyState === WebSocket.OPEN) socket.close(1011);
  }

  #deps(): RegistryDeps {
    const { ROOMS } = this.env;
    const room = (id: RoomId) => ROOMS.get(ROOMS.idFromName(id));
    return {
      registry: this.#registry,
      players: this.#waiting,
      roomSteps: {
        create: (input) => room(input.place.id).create(input),
        sleep: (seen) => room(seen.id).sleep(seen),
        settle: (open) => room(open.id).settle(open),
        wake: (open, by) => room(open.id).wake(open, by),
        admit: (id, profile) => room(id).admit(id, profile),
        rename: (id, name) => room(id).rename(id, name),
        end: (seen) => room(seen.id).end(seen),
      },
      now: Date.now,
      newId: () => crypto.randomUUID(),
      randomBytes: () => crypto.getRandomValues(new Uint8Array(32)),
    };
  }
}
