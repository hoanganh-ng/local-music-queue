import type { Seen } from "../domain/open-rooms.ts";
import { refuse } from "../domain/outcome.ts";
import { finishClosing } from "./finish-closing.ts";
import type { RoomDeps } from "./messages.ts";
import { saveAndSendRoomEvent } from "./save-room-event.ts";

/** "ended" only once its place is free and its record deleted. */
export async function endOwnRoom(deps: RoomDeps, seen: Seen): Promise<"ended" | "stale" | "gone"> {
  const { outcome, isClosing } = await saveAndSendRoomEvent(deps, seen.id, ({ draft, turn }) => {
    if (turn !== seen.turn) return refuse("stale");
    draft.isClosing = true;
    return { ok: true };
  });
  if (isClosing) {
    // Try once more before making the caller wait for the saved wake-up.
    await finishClosing(deps, seen.id).catch(() => finishClosing(deps, seen.id));
    return "ended";
  }
  return !outcome.ok && outcome.reason === "stale" ? "stale" : "gone";
}
