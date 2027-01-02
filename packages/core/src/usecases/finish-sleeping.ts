import type { Seen } from "../domain/open-rooms.ts";
import { finishClosing } from "./finish-closing.ts";
import type { RoomDeps } from "./messages.ts";
import { saveAndSendRoomEvent } from "./save-room-event.ts";

/**
 * Frees the place of a room that has fallen asleep. Safe to repeat: until the room has saved that it
 * is done, its wake-up does so. Answers false if the Registry does not know the room, which then
 * ends, because nobody could ever wake it.
 */
export async function finishSleeping(deps: RoomDeps, asleep: Seen): Promise<boolean> {
  const isKnown = await deps.registrySteps.sleepPlace(asleep);
  const { isClosing } = await saveAndSendRoomEvent(deps, asleep.id, ({ draft, turn }) => {
    if (turn !== asleep.turn) return { ok: true }; // woken meanwhile
    if (isKnown) {
      draft.holdsPlace = false;
      draft.player = null;
    } else {
      draft.isClosing = true;
    }
    return { ok: true };
  });
  if (isClosing) await finishClosing(deps, asleep.id);
  return isKnown;
}
