import type { RoomId } from "../domain/ids.ts";
import type { RoomDeps } from "./messages.ts";
import { runAnyRoomEvent } from "./run-room-event.ts";

/** Passing the time is all a wake-up does, so an extra or late one is harmless. */
export async function wakeRoom(deps: RoomDeps, id: RoomId): Promise<void> {
  await runAnyRoomEvent(deps, id, () => ({ ok: true }));
}
