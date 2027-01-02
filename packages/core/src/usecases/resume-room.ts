import type { PlayId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

type ResumeRefusal = "forbidden" | "stale-play" | "not-paused";

/** `seen` is the play on the owner's page, or null for none, and must still be the current one. */
export function resumeRoom(
  deps: RoomDeps,
  from: MemberRequest,
  seen: PlayId | null,
): Promise<Outcome<ResumeRefusal | MemberRefusal>> {
  return runMemberAction(deps, from, (work): Outcome<ResumeRefusal> => {
    const { room } = work;
    const role = room.roleOf(from.person);
    if (role === null || !isAllowed(role, "control-playback")) return refuse("forbidden");
    if ((room.toSnapshot().playback.current?.id ?? null) !== seen) return refuse("stale-play");
    const resumed = room.resume(from.person, work.now);
    if (!resumed.ok) return resumed;
    work.log(resumed);
    return { ok: true };
  });
}
