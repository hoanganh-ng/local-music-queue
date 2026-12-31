import type { RoomId } from "../domain/ids.ts";
import type { RoomDeps } from "./messages.ts";

/**
 * Safe to repeat. The room goes last: its record and wake-up are what remembers that the place may
 * still have to be freed.
 */
export async function finishClosing(deps: RoomDeps, id: RoomId): Promise<void> {
  await deps.registrySteps.releasePlace(id);
  await deps.rooms.remove(id);
}
