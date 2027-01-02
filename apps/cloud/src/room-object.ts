import { DurableObject } from "cloudflare:workers";
import { connectionId, type PersonId, type RoomId } from "@lmq/core/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "@lmq/core/domain/limits.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import { isOpenTurn, type Seen } from "@lmq/core/domain/open-rooms.ts";
import type { PlayerName } from "@lmq/core/domain/player-name.ts";
import type { NewRoom, RoomSteps } from "@lmq/core/ports/room-steps.ts";
import { admit } from "@lmq/core/usecases/admit.ts";
import { createRoom } from "@lmq/core/usecases/create-room.ts";
import { disconnectMember } from "@lmq/core/usecases/disconnect-member.ts";
import { disconnectPlayer } from "@lmq/core/usecases/disconnect-player.ts";
import { endOwnRoom } from "@lmq/core/usecases/end-own-room.ts";
import type { RoomDeps } from "@lmq/core/usecases/messages.ts";
import { renameRoom } from "@lmq/core/usecases/rename-room.ts";
import { turnOf } from "@lmq/core/usecases/room-view.ts";
import { settleTurn } from "@lmq/core/usecases/settle-turn.ts";
import { sleepOwnRoom } from "@lmq/core/usecases/sleep-own-room.ts";
import { wakeRoom } from "@lmq/core/usecases/wake-room.ts";
import { wakeSleepingRoom } from "@lmq/core/usecases/wake-sleeping-room.ts";
import { isWebSocket, readRoomCaller } from "./player-identity.ts";
import { onPageMessage, openPage, roomIdFromPage } from "./room-pages.ts";
import { onPlayerMessage, openPlayer } from "./room-player.ts";
import { RoomSockets } from "./room-sockets.ts";
import { createRoomStorage } from "./room-storage.ts";

export class RoomObject extends DurableObject implements RoomSteps {
  readonly #rooms = createRoomStorage(this.ctx.storage);
  readonly #sockets = new RoomSockets(this.ctx);
  #needsReconcile = true;

  override async fetch(request: Request): Promise<Response> {
    if (!isWebSocket(request)) return new Response(null, { status: 426 });
    const caller = readRoomCaller(request);
    if (caller === null) return new Response(null, { status: 401 });
    await this.#beforeEvent();
    if (caller.kind === "page") {
      const room = roomIdFromPage(request) ?? this.#rooms.load()?.room.id ?? null;
      if (room === null) return new Response(null, { status: 404 });
      return openPage(this.#sockets, this.#deps(), caller, room, this.env.SESSION_KEY);
    }
    return openPlayer(this.#sockets, caller, this.#openRoom());
  }

  /** What a player may come into. */
  #openRoom(): Seen | null {
    const record = this.#rooms.load();
    if (record === null || record.isClosing) return null;
    const turn = turnOf(record);
    return isOpenTurn(turn) ? { id: record.room.id, turn } : null;
  }

  override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    try {
      await this.#receive(socket, data);
    } catch {
      // Not saved, so it cannot be answered. Whoever sent it reconnects and repeats it.
      socket.close(1011);
    }
  }

  async #receive(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    await this.#beforeEvent();
    const held = this.#sockets.of(socket);
    const room = this.#rooms.load()?.room.id;
    if (held === null || room === undefined) {
      socket.close(1011);
      return;
    }
    if (held.kind === "page") {
      await onPageMessage(this.#sockets, this.#deps(), socket, held, room, data);
    } else {
      await onPlayerMessage(this.#sockets, this.#deps(), socket, held, room, data);
    }
  }

  override async webSocketClose(socket: WebSocket): Promise<void> {
    // Without an answer the other side waits ten seconds before the connection counts as closed.
    socket.close();
    await this.#gone(socket);
  }

  override async webSocketError(socket: WebSocket): Promise<void> {
    socket.close();
    await this.#gone(socket);
  }

  create(room: NewRoom): Promise<void> {
    return this.#step(() => createRoom(this.#deps(), room));
  }

  sleep(seen: Seen): Promise<"asleep" | "stale" | "gone"> {
    return this.#step(() => sleepOwnRoom(this.#deps(), seen));
  }

  settle(open: Seen): Promise<"open" | "asleep" | "gone"> {
    return this.#step(() => settleTurn(this.#deps(), open));
  }

  wake(open: Seen, by: PersonId): Promise<void> {
    return this.#step(() => wakeSleepingRoom(this.#deps(), open, by));
  }

  admit(id: RoomId, profile: Profile): Promise<"in" | "sleeping" | "gone"> {
    return this.#step(() => admit(this.#deps(), id, profile));
  }

  rename(id: RoomId, name: PlayerName | null): Promise<void> {
    return this.#step(() => renameRoom(this.#deps(), id, name));
  }

  end(seen: Seen): Promise<"ended" | "stale" | "gone"> {
    return this.#step(() => endOwnRoom(this.#deps(), seen));
  }

  override async alarm(): Promise<void> {
    // Cloudflare takes the current alarm before running it.
    this.#rooms.forgetAlarm();
    try {
      await this.#beforeEvent();
      const record = this.#rooms.load();
      if (record !== null) await wakeRoom(this.#deps(), record.room.id);
    } catch {
      this.#rooms.forgetAlarm();
      await this.ctx.storage.setAlarm(Date.now() + CLEANUP_RETRY_MS);
    }
  }

  async #step<T>(run: () => Promise<T>): Promise<T> {
    await this.#beforeEvent();
    return run();
  }

  async #beforeEvent(): Promise<void> {
    if (!this.#needsReconcile) return;
    // Cleared first, so that a disconnect that fails meanwhile is not forgotten.
    this.#needsReconcile = false;
    try {
      await this.#reconcile();
    } catch (error) {
      this.#needsReconcile = true;
      throw error;
    }
  }

  async #gone(socket: WebSocket): Promise<void> {
    try {
      await this.#beforeEvent();
      await this.#disconnect(socket);
    } catch {
      this.#needsReconcile = true;
    }
  }

  async #disconnect(socket: WebSocket): Promise<void> {
    const held = this.#sockets.of(socket);
    const record = this.#rooms.load();
    if (held === null || record === null) return;
    if (held.kind === "page") {
      await disconnectMember(this.#deps(), {
        room: record.room.id,
        person: held.profile.id,
        connection: held.connection,
      });
      return;
    }
    if (!held.hasSaidHello) return;
    await disconnectPlayer(this.#deps(), {
      room: record.room.id,
      pairing: held.pairing,
      connection: held.connection,
    });
  }

  async #reconcile(): Promise<void> {
    const record = this.#rooms.load();
    if (record === null) return;
    const { id } = record.room;
    if (record.player !== null && !this.#sockets.hasPlayer(record.player)) {
      await disconnectPlayer(this.#deps(), {
        room: id,
        pairing: record.pairing,
        connection: record.player,
      });
    }
    const pages = this.#sockets.inRoom(id);
    for (const member of record.room.members.members) {
      if (!member.isHere || pages.some((page) => page.person === member.id)) continue;
      await disconnectMember(this.#deps(), {
        room: id,
        person: member.id,
        connection: connectionId("lost"),
      });
    }
  }

  #deps(): RoomDeps {
    const { REGISTRY } = this.env;
    const registry = () => REGISTRY.get(REGISTRY.idFromName("registry"));
    return {
      rooms: {
        change: (id, apply) => this.#rooms.change(id, apply),
        readLog: (id, before, limit) => this.#rooms.readLog(id, before, limit),
        remove: async (id) => {
          await this.#rooms.remove(id);
          // A player that never said hello is not in the record, so it is told here.
          this.#sockets.sendAway();
        },
      },
      connections: this.#sockets,
      delivery: this.#sockets.delivery(),
      registrySteps: {
        releasePlace: (id) => registry().releasePlace(id),
        sleepPlace: (asleep) => registry().sleepPlace(asleep),
      },
      now: Date.now,
      newId: () => crypto.randomUUID(),
    };
  }
}
