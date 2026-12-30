import type { RoomId } from "../domain/ids.ts";
import { changeRegistry } from "./change-registry.ts";
import type { Deps } from "./messages.ts";

/**
 * Safe to repeat. The room goes last: its record and wake-up are what remembers that the place may
 * still have to be freed.
 */
export async function finishClosing(deps: Deps, id: RoomId): Promise<void> {
  await changeRegistry(deps, ({ registry, starting }) => {
    registry.closeRoom(id);
    starting.delete(id);
  });
  await deps.rooms.remove(id);
}
