import type { RoomId } from "../domain/ids.ts";
import type { PlayerName } from "../domain/player-name.ts";
import type { RoomDeps } from "./messages.ts";
import { runAnyRoomEvent } from "./run-room-event.ts";

/** The Registry says what the player is called now. Nobody in the room acted, so no activity. */
export async function renameRoom(
  deps: RoomDeps,
  id: RoomId,
  name: PlayerName | null,
): Promise<void> {
  await runAnyRoomEvent(deps, id, ({ draft }) => {
    draft.name = name;
    return { ok: true };
  });
}
