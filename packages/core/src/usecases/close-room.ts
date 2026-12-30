import type { RoomId } from "../domain/ids.ts";
import { finishClosing } from "./finish-closing.ts";
import type { Deps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

/**
 * Ends a room for the service itself, which has already checked that it may. Not for adapters.
 * Resolves only once the room and its place are gone, even if they were partly gone before.
 */
export async function closeRoom(deps: Deps, id: RoomId): Promise<void> {
  await runRoomEvent(deps, id, ({ draft }) => {
    draft.isClosing = true;
    return { ok: true };
  });
  // The shared path hides a failed cleanup and skips a room without a record, so do it here too.
  await finishClosing(deps, id);
}
