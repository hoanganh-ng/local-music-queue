import { DurableObject } from "cloudflare:workers";
import type { RoomId } from "@lmq/core/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "@lmq/core/domain/limits.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import type { NewRoom, RoomSteps } from "@lmq/core/ports/room-steps.ts";
import { closeOwnRoom } from "@lmq/core/usecases/close-own-room.ts";
import { createRoom } from "@lmq/core/usecases/create-room.ts";
import { isRoomLive } from "@lmq/core/usecases/is-room-live.ts";
import { letIn } from "@lmq/core/usecases/let-in.ts";
import type { RoomDeps } from "@lmq/core/usecases/messages.ts";
import { wakeRoom } from "@lmq/core/usecases/wake-room.ts";
import { createRoomStorage } from "./room-storage.ts";

export class RoomObject extends DurableObject implements RoomSteps {
  readonly #rooms = createRoomStorage(this.ctx.storage);

  override async fetch(): Promise<Response> {
    // Room sockets are built in Task 6.
    return new Response(null, { status: 501 });
  }

  create(room: NewRoom): Promise<void> {
    return createRoom(this.#deps(), room);
  }

  isLive(id: RoomId): Promise<boolean> {
    return isRoomLive(this.#deps(), id);
  }

  letIn(id: RoomId, profile: Profile): Promise<boolean> {
    return letIn(this.#deps(), id, profile);
  }

  close(id: RoomId): Promise<"closed" | "missing"> {
    return closeOwnRoom(this.#deps(), id);
  }

  override async alarm(): Promise<void> {
    // Cloudflare takes the current alarm before running it.
    this.#rooms.forgetAlarm();
    try {
      const record = this.#rooms.load();
      if (record !== null) await wakeRoom(this.#deps(), record.room.id);
    } catch {
      this.#rooms.forgetAlarm();
      await this.ctx.storage.setAlarm(Date.now() + CLEANUP_RETRY_MS);
    }
  }

  #deps(): RoomDeps {
    return {
      rooms: this.#rooms,
      connections: { inRoom: () => [] },
      delivery: { send: async () => {} },
      registrySteps: {
        releasePlace: (id) => {
          const binding = this.env.REGISTRY;
          return binding.get(binding.idFromName("registry")).releasePlace(id);
        },
      },
      now: Date.now,
      newId: () => crypto.randomUUID(),
    };
  }
}
