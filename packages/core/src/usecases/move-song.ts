import type { EntryId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { Room } from "../domain/room.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

type MoveRefusal = "not-waiting" | "auto-pick" | "forbidden";

export function moveSong(
  deps: RoomDeps,
  from: MemberRequest,
  id: EntryId,
  toIndex: number,
): Promise<Outcome<MoveRefusal | MemberRefusal>> {
  const { person } = from;
  return runMemberAction(deps, from, (work): Outcome<MoveRefusal> => {
    const { room } = work;
    const role = room.roleOf(person);
    if (role === null || !isAllowed(role, "move-song")) return refuse("forbidden");
    const before = waitingOrder(room);
    const moved = room.moveSong(id, toIndex, person);
    if (!moved.ok) return moved;
    // The room reports a move even when the song stayed where it was.
    const isChanged = waitingOrder(room).some((entry, at) => entry !== before[at]);
    if (isChanged) work.log(moved);
    return { ok: true };
  });
}

function waitingOrder(room: Room): readonly EntryId[] {
  return room.toSnapshot().playback.queue.entries.map((entry) => entry.id);
}
