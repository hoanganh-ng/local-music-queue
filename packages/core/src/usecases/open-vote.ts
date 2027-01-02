import type { PlayId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import type { Room } from "../domain/room.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

type OpenVoteRefusal = "forbidden" | Extract<ReturnType<Room["openVote"]>, { ok: false }>["reason"];

/** `seen` is the play on the guest's page, so a late tap cannot open a vote on the song after it. */
export function openVote(
  deps: RoomDeps,
  from: MemberRequest,
  seen: PlayId,
): Promise<Outcome<OpenVoteRefusal | MemberRefusal>> {
  return runMemberAction(deps, from, (work): Outcome<OpenVoteRefusal> => {
    const { room, now } = work;
    const role = room.roleOf(from.person);
    if (role === null || !isAllowed(role, "vote")) return refuse("forbidden");
    const opened = room.openVote(seen, from.person, now);
    if (!opened.ok) return opened;
    work.log(opened);
    return { ok: true };
  });
}
