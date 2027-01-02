import type { EpochMs, PersonId } from "../domain/ids.ts";
import { LOOKUP_TIMEOUT_MS } from "../domain/limits.ts";
import { lookupsInWindow, takeLookupSlot } from "../domain/lookup-limit.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import { hasFreeSlot } from "../domain/queue.ts";
import type { VideoId } from "../domain/song.ts";
import type { PersonLookup, RoomRecord } from "../ports/room-store.ts";
import type { MemberRequest, RoomDeps, RoomMessage } from "./messages.ts";
import { runMemberAction } from "./run-room-event.ts";

export type LookupRefusal =
  | "forbidden"
  | "player-offline"
  | "limit-reached"
  | "too-many-lookups"
  | "room-ended"
  | "not-a-member";

/** Saves who asked, then sends the player the message. A null video means a search. */
export function askPlayer(
  deps: RoomDeps,
  from: MemberRequest,
  videoId: VideoId | null,
  message: RoomMessage,
): Promise<Outcome<LookupRefusal>> {
  const { person, command: id } = from;
  return runMemberAction(deps, from, (work): Outcome<LookupRefusal> => {
    const { room, draft, now } = work;
    const role = room.roleOf(person);
    if (role === null || !isAllowed(role, "search")) return refuse("forbidden");
    if (draft.player === null) return refuse("player-offline");
    // What is found can only be added, so without a free slot the speaker would work for nothing.
    const { queue } = room.toSnapshot().playback;
    if (!hasFreeSlot(queue, person)) return refuse("limit-reached");
    const asked = draft.askedAt.find(([asker]) => asker === person)?.[1] ?? [];
    const times = takeLookupSlot(asked, now);
    if (times === null) return refuse("too-many-lookups");

    draft.askedAt = [...othersStillCounted(draft.askedAt, person, now), [person, times]];
    draft.lookupCount++;
    const order = draft.lookupCount;
    const due = now + LOOKUP_TIMEOUT_MS;
    const lookup: PersonLookup = { kind: "person", videoId, id, person, order, due };
    draft.lookups = [...draft.lookups, lookup];
    work.tellPlayer(message);
    return { ok: true };
  });
}

/** Without this, everyone who ever asked would stay in the room's record. */
function othersStillCounted(
  askedAt: RoomRecord["askedAt"],
  person: PersonId,
  now: EpochMs,
): RoomRecord["askedAt"] {
  return askedAt.filter(
    ([asker, times]) => asker !== person && lookupsInWindow(times, now).length > 0,
  );
}
