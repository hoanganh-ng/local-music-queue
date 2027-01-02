import type { RoomId } from "../domain/ids.ts";
import type { Profile } from "../domain/members.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import type { RoomDeps } from "./messages.ts";
import { runAnyRoomEvent } from "./run-room-event.ts";

/** Lets in whoever has the code. A sleeping room takes nobody new, and a visit is no activity. */
export async function admit(
  deps: RoomDeps,
  id: RoomId,
  profile: Profile,
): Promise<"in" | "sleeping" | "gone"> {
  const entered = await runAnyRoomEvent(deps, id, (work): Outcome<"sleeping"> => {
    if (work.isAsleep && work.room.roleOf(profile.id) === null) return refuse("sleeping");
    if (!work.isAsleep) work.log(work.room.noteActivity(work.now));
    work.log(work.room.arrive(profile, work.now));
    const isHere = deps.connections.inRoom(id).some(({ person }) => person === profile.id);
    if (!isHere) work.room.leave(profile.id, work.now); // here only once a page connects
    return { ok: true };
  });
  if (entered.ok) return "in";
  return entered.reason === "sleeping" ? "sleeping" : "gone";
}
