import type { Seen } from "../domain/open-rooms.ts";
import type { RoomDeps } from "./messages.ts";
import { runAnyRoomEvent } from "./run-room-event.ts";

/**
 * Whether the room is open in this turn. "asleep" means that it is not and never will be: a waking
 * for this turn that arrives later is refused.
 */
export async function settleTurn(deps: RoomDeps, open: Seen): Promise<"open" | "asleep" | "gone"> {
  let isOpen = false;
  const settled = await runAnyRoomEvent(deps, open.id, (work) => {
    isOpen = work.turn === open.turn;
    if (isOpen) {
      // Again, because the process may have stopped between saving the waking and telling the pages.
      for (const { id, person } of deps.connections.inRoom(open.id)) {
        if (person !== "screen") work.tellView(id, person);
      }
    } else if (work.isAsleep && work.turn < open.turn) {
      work.draft.turn = open.turn + 1;
    }
    return { ok: true };
  });
  if (!settled.ok) return "gone";
  return isOpen ? "open" : "asleep";
}
