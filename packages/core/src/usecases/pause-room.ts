import type { PlayId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

type PauseRefusal = "forbidden" | "stale-play" | "already-paused";

/** `seen` is the play on the owner's page, or null for none, and must still be the current one. */
export function pauseRoom(
  deps: RoomDeps,
  from: MemberRequest,
  seen: PlayId | null,
): Promise<Outcome<PauseRefusal | MemberRefusal>> {
  return runMemberAction(deps, from, (work): Outcome<PauseRefusal> => {
    const { room } = work;
    const role = room.roleOf(from.person);
    if (role === null || !isAllowed(role, "control-playback")) return refuse("forbidden");
    if ((room.toSnapshot().playback.current?.id ?? null) !== seen) return refuse("stale-play");
    const paused = room.pause(from.person, work.now);
    if (!paused.ok) return paused;
    work.log(paused);
    return { ok: true };
  });
}
