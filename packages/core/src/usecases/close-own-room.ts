import type { RoomId } from "../domain/ids.ts";
import { finishClosing } from "./finish-closing.ts";
import type { RoomDeps } from "./messages.ts";
import { saveAndSendRoomEvent } from "./run-room-event.ts";

export async function closeOwnRoom(deps: RoomDeps, id: RoomId): Promise<"closed" | "missing"> {
  const { isClosing } = await saveAndSendRoomEvent(deps, id, ({ draft }) => {
    draft.isClosing = true;
    return { ok: true };
  });
  if (!isClosing) return "missing";
  // Try once more before making the caller wait for the saved wake-up.
  await finishClosing(deps, id).catch(() => finishClosing(deps, id));
  return "closed";
}
