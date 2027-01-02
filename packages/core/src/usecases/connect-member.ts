import type { PersonId, RoomId } from "../domain/ids.ts";
import type { Profile } from "../domain/members.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import type { ResultSet, RoomRecord } from "../ports/room-store.ts";
import type { RoomDeps } from "./messages.ts";
import { runAnyRoomEvent } from "./run-room-event.ts";
import { type PageView, pageView } from "./sleeping-view.ts";

// The profile comes from the adapter's verified connection. Its page may have closed again already.
export type MemberConnection = {
  readonly room: RoomId;
  readonly profile: Profile;
  readonly isDeliberate: boolean; // false if the page reconnected by itself
};

type OwnResults = Pick<ResultSet, "lookup" | "videos">;

/**
 * Brings a member's page up to date. Only a person who came back on purpose counts as active, and
 * only while the room is open.
 */
export function connectMember(
  deps: RoomDeps,
  { room: id, profile, isDeliberate }: MemberConnection,
): Promise<
  Outcome<
    "room-ended" | "not-a-member",
    { readonly shown: PageView; readonly results: OwnResults | null }
  >
> {
  let at = 0; // the event's one clock reading, for the answer
  return runAnyRoomEvent(
    deps,
    id,
    (work): Outcome<"not-a-member"> => {
      at = work.now;
      if (work.room.roleOf(profile.id) === null) return refuse("not-a-member");
      if (isDeliberate && !work.isAsleep) work.log(work.room.noteActivity(at));
      work.log(work.room.arrive(profile, at));
      const isHere = deps.connections.inRoom(id).some(({ person }) => person === profile.id);
      if (!isHere) work.room.leave(profile.id, at); // its disconnect was handled before this
      return { ok: true };
    },
    (record) => ({
      shown: pageView(record, profile.id, at),
      results: ownResults(record, profile.id),
    }),
  );
}

/** So that an answer is not lost if the page that asked had closed. */
function ownResults(record: RoomRecord, person: PersonId): OwnResults | null {
  const kept = record.results.find((result) => result.person === person);
  return kept === undefined ? null : { lookup: kept.lookup, videos: kept.videos };
}
