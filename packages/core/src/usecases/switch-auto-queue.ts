import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

export function switchAutoQueue(
  deps: RoomDeps,
  from: MemberRequest,
  isEnabled: boolean,
): Promise<Outcome<"forbidden" | MemberRefusal>> {
  return runMemberAction(deps, from, (work): Outcome<"forbidden"> => {
    const { room } = work;
    const role = room.roleOf(from.person);
    if (role === null || !isAllowed(role, "switch-auto-queue")) return refuse("forbidden");
    work.log(room.switchAutoQueue(isEnabled, from.person));
    return { ok: true };
  });
}
