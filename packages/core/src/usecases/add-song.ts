import { type CommandId, entryId, type PersonId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { isAllowed } from "../domain/permissions.ts";
import { type FoundVideo, toSong, type VideoId } from "../domain/song.ts";
import type { RoomRecord } from "../ports/room-store.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";
import { type MemberRefusal, runMemberAction } from "./run-room-event.ts";

type Chosen = { readonly lookup: CommandId; readonly videoId: VideoId };
type AddRefusal =
  "forbidden" | "search-again" | "live-stream" | "limit-reached" | "already-waiting";

/** The song comes from what the speaker found for this person, never from the request. */
export function addSong(
  deps: RoomDeps,
  from: MemberRequest,
  pick: Chosen,
): Promise<Outcome<AddRefusal | MemberRefusal>> {
  const { person } = from;
  return runMemberAction(deps, from, (work): Outcome<AddRefusal> => {
    const { room, draft } = work;
    const role = room.roleOf(person);
    if (role === null || !isAllowed(role, "add-song")) return refuse("forbidden");
    const video = foundFor(draft.results, person, pick);
    if (video === undefined) return refuse("search-again");
    const converted = toSong(video);
    if (!converted.ok) return converted;
    const add = { entryId: entryId(work.newId()), song: converted.song, by: person };
    const added = room.addSong(add);
    if (!added.ok) return added;
    work.log(added);
    return { ok: true };
  });
}

function foundFor(
  results: RoomRecord["results"],
  person: PersonId,
  { lookup, videoId }: Chosen,
): FoundVideo | undefined {
  const kept = results.find((result) => result.person === person && result.lookup === lookup);
  return kept?.videos.find((video) => video.videoId === videoId);
}
