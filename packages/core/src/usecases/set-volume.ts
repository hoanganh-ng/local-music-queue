import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { runMemberAction } from "./run-room-event.ts";

export function setVolume(
  deps: RoomDeps,
  from: MemberRequest,
  percent: number,
): Promise<Outcome<"forbidden" | "out-of-range" | "room-ended" | "not-a-member">> {
  return runMemberAction(deps, from, ({ room }) => {
    const role = room.roleOf(from.person);
    if (role === null || !isAllowed(role, "control-playback")) return refuse("forbidden");
    return room.setVolume(percent);
  });
}
