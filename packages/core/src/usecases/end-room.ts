import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { runAnyMemberAction } from "./run-room-event.ts";

/** Also while the room sleeps. */
export function endRoom(
  deps: RoomDeps,
  from: MemberRequest,
): Promise<Outcome<"forbidden" | "room-ended" | "not-a-member" | "stale-confirmation">> {
  return runAnyMemberAction(deps, from, ({ room, draft }) => {
    const role = room.roleOf(from.person);
    if (role === null || !isAllowed(role, "end-room")) return refuse("forbidden");
    draft.isClosing = true;
    return { ok: true };
  });
}
