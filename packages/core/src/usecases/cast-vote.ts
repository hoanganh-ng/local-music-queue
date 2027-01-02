import type { PlayId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { Room } from "../domain/room.ts";
import type { Choice } from "../domain/skip-vote.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

type CastVoteRefusal = "forbidden" | Extract<ReturnType<Room["castVote"]>, { ok: false }>["reason"];

/** `seen` is the play on the guest's page, so a late ballot cannot count against the song after it. */
export function castVote(
  deps: RoomDeps,
  from: MemberRequest,
  seen: PlayId,
  choice: Choice,
): Promise<Outcome<CastVoteRefusal | MemberRefusal>> {
  return runMemberAction(deps, from, (work): Outcome<CastVoteRefusal> => {
    const { room, now } = work;
    const role = room.roleOf(from.person);
    if (role === null || !isAllowed(role, "vote")) return refuse("forbidden");
    const cast = room.castVote(seen, from.person, choice, now);
    if (!cast.ok) return cast;
    work.log(cast);
    return { ok: true };
  });
}
