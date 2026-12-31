import type { RoomId } from "../domain/ids.ts";
import type { RoomDeps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

export async function isRoomLive(deps: RoomDeps, id: RoomId): Promise<boolean> {
  const checked = await runRoomEvent(deps, id, () => ({ ok: true }));
  return checked.ok;
}
