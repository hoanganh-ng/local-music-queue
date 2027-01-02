import type { EntryId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { mayRemove } from "../domain/permissions.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

export function removeSong(
  deps: RoomDeps,
  from: MemberRequest,
  id: EntryId,
): Promise<Outcome<"not-waiting" | "forbidden" | MemberRefusal>> {
  const { person } = from;
  return runMemberAction(deps, from, (work): Outcome<"not-waiting" | "forbidden"> => {
    const { room } = work;
    // Whether it is allowed depends on whose song it is, so the entry comes first.
    const entry = room.findWaiting(id);
    if (entry === null) return refuse("not-waiting");
    const role = room.roleOf(person);
    if (role === null || !mayRemove(role, person, entry)) return refuse("forbidden");
    const removed = room.removeSong(id, person);
    if (!removed.ok) return removed;
    work.log(removed);
    return { ok: true };
  });
}
