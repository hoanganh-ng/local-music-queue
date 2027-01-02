import type { PlayId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

type SkipRefusal = "forbidden" | "nothing-playing" | "stale-play";

/** `seen` is the play on the owner's page, so a late tap cannot skip the song after it. */
export function skipSong(
  deps: RoomDeps,
  from: MemberRequest,
  seen: PlayId,
): Promise<Outcome<SkipRefusal | MemberRefusal>> {
  return runMemberAction(deps, from, (work): Outcome<SkipRefusal> => {
    const { room } = work;
    const role = room.roleOf(from.person);
    if (role === null || !isAllowed(role, "skip-directly")) return refuse("forbidden");
    const skipped = room.skip(seen, from.person);
    if (!skipped.ok) return skipped;
    work.log(skipped);
    return { ok: true };
  });
}
