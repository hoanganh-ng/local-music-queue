import type { RoomId } from "../domain/ids.ts";
import type { Profile } from "../domain/members.ts";
import type { RoomDeps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

export async function letIn(deps: RoomDeps, id: RoomId, profile: Profile): Promise<boolean> {
  const entered = await runRoomEvent(deps, id, (work) => {
    work.log(work.room.noteActivity(work.now));
    work.log(work.room.arrive(profile, work.now));
    const isHere = deps.connections.inRoom(id).some(({ person }) => person === profile.id);
    if (!isHere) work.room.leave(profile.id, work.now); // here only once a page connects
    return { ok: true };
  });
  return entered.ok;
}
