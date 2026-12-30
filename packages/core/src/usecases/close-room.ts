import type { RoomId } from "../domain/ids.ts";
import { changeRegistry } from "./change-registry.ts";
import { finishClosing } from "./finish-closing.ts";
import type { Deps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

/**
 * Ends a room for the service itself, which has already checked that it may. Not for adapters.
 * Resolves only once the room and its place are gone, even if they were partly gone before. A
 * rejection means that this is not confirmed, not that the room is still open.
 */
export async function closeRoom(deps: Deps, id: RoomId): Promise<void> {
  const wasLive = await markClosing(deps, id);
  // A room seen a second time as missing is gone for good, because an ID is created only once.
  if (!wasLive && !(await releaseUnpublished(deps, id))) await markClosing(deps, id);
  // The shared path hides a failed cleanup and skips a room without a record, so do it here too.
  await finishClosing(deps, id);
}

/** False if the room was closing already or has no record. */
async function markClosing(deps: Deps, id: RoomId): Promise<boolean> {
  const { ok } = await runRoomEvent(deps, id, ({ draft }) => {
    draft.isClosing = true;
    return { ok: true };
  });
  return ok;
}

/**
 * Releases the place of a room that is still starting: no player knows it, and its creator ends it
 * on finding the place gone. False if the room holds a published place, because it may have been
 * created since we looked, and a live room must be closing before its place is released.
 */
function releaseUnpublished(deps: Deps, id: RoomId): Promise<boolean> {
  return changeRegistry(deps, ({ registry, starting }) => {
    if (starting.delete(id)) registry.closeRoom(id);
    return !registry.toSnapshot().openRooms.rooms.some((room) => room.id === id);
  });
}
