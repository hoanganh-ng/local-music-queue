import { CLEANUP_RETRY_MS } from "../domain/limits.ts";
import type { Seen } from "../domain/open-rooms.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";
import { settleStart } from "./settle-start.ts";

/** Finishes every start that is due. An extra or late wake-up is harmless. */
export async function wakeRegistry(deps: RegistryDeps): Promise<void> {
  const due = await changeRegistry(deps, ({ registry, starting, now }) => {
    const rooms = [...starting].filter(([, at]) => at <= now).map(([id]) => id);
    // Moved on first, so that a start that cannot be settled now is tried again.
    for (const id of rooms) starting.set(id, now + CLEANUP_RETRY_MS);
    // One without a place can only be a first start whose place was released meanwhile.
    return rooms.map((id): Seen => ({ id, turn: registry.find(id)?.room.turn ?? 1 }));
  });
  await Promise.allSettled(due.map((reserved) => settleStart(deps, reserved)));
}
