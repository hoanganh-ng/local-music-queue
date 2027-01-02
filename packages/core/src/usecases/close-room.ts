import type { Seen } from "../domain/open-rooms.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";
import { releasePlace } from "./release-place.ts";

/**
 * Ends a room for the service itself, which has already checked that it may. Not for adapters.
 * Resolves only once the room and its place are gone, even if they were partly gone before. A
 * rejection means that this is not confirmed, not that the room is still there. False, and nothing
 * happened, if it is in another turn by now.
 */
export async function closeRoom(deps: RegistryDeps, seen: Seen): Promise<boolean> {
  const { id } = seen;
  const first = await deps.roomSteps.end(seen);
  if (first !== "gone") return first === "ended";
  await changeRegistry(deps, ({ registry, starting }) => {
    // If it was published since we looked, the Room must close it before its place is released.
    if (starting.delete(id)) registry.closeRoom(id);
  });
  // Look again because the creator may already have saved the room.
  const second = await deps.roomSteps.end(seen);
  if (second === "gone") await releasePlace(deps, id);
  return second !== "stale";
}
