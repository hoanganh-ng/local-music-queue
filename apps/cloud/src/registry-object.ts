import { DurableObject } from "cloudflare:workers";
import type { RoomId } from "@lmq/core/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "@lmq/core/domain/limits.ts";
import type { RegistrySteps } from "@lmq/core/ports/registry-steps.ts";
import type { RegistryDeps } from "@lmq/core/usecases/messages.ts";
import { releasePlace } from "@lmq/core/usecases/release-place.ts";
import { wakeRegistry } from "@lmq/core/usecases/wake-registry.ts";
import { createRegistryStorage } from "./registry-storage.ts";

export class RegistryObject extends DurableObject implements RegistrySteps {
  readonly #registry = createRegistryStorage(this.ctx.storage);

  releasePlace(id: RoomId): Promise<void> {
    return releasePlace(this.#deps(), id);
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

  #deps(): RegistryDeps {
    const { ROOMS } = this.env;
    const room = (id: RoomId) => ROOMS.get(ROOMS.idFromName(id));
    return {
      registry: this.#registry,
      players: { isOnline: () => false, send: async () => {} },
      roomSteps: {
        create: (input) => room(input.place.id).create(input),
        isLive: (id) => room(id).isLive(id),
        letIn: (id, profile) => room(id).letIn(id, profile),
        close: (id) => room(id).close(id),
      },
      now: Date.now,
      newId: () => crypto.randomUUID(),
      randomBytes: () => crypto.getRandomValues(new Uint8Array(32)),
    };
  }
}
