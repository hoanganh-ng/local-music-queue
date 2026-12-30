import type { RoomId } from "../domain/ids.ts";
import type { Deps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

/** Passing the time is all a wake-up does, so an extra or late one is harmless. */
export async function wakeRoom(deps: Deps, id: RoomId): Promise<void> {
  await runRoomEvent(deps, id, () => ({ ok: true }));
}
