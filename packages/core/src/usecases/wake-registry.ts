import { CLEANUP_RETRY_MS } from "../domain/limits.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";
import { settleStart } from "./settle-start.ts";

/** Finishes every start that is due. An extra or late wake-up is harmless. */
export async function wakeRegistry(deps: RegistryDeps): Promise<void> {
  const due = await changeRegistry(deps, ({ starting, now }) => {
    const rooms = [...starting].filter(([, at]) => at <= now).map(([id]) => id);
    // Moved on first, so that a start that cannot be settled now is tried again.
    for (const id of rooms) starting.set(id, now + CLEANUP_RETRY_MS);
    return rooms;
  });
  await Promise.allSettled(due.map((id) => settleStart(deps, id)));
}
