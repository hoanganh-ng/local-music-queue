import type { PersonId } from "../domain/ids.ts";
import { isOpenTurn, type Seen } from "../domain/open-rooms.ts";
import type { RoomDeps } from "./messages.ts";
import { runAnyRoomEvent } from "./run-room-event.ts";

/**
 * Opens a sleeping room in the turn that the Registry has reserved for it. Changes nothing if it
 * comes again, or so late that the room has gone on without it.
 */
export async function wakeSleepingRoom(deps: RoomDeps, open: Seen, by: PersonId): Promise<void> {
  await runAnyRoomEvent(deps, open.id, (work) => {
    if (work.isAsleep && isOpenTurn(open.turn) && open.turn > work.turn) work.wakeUp(open.turn, by);
    return { ok: true };
  });
}
