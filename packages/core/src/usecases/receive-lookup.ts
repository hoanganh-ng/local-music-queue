import type { CommandId, EntryId } from "../domain/ids.ts";
import { RESULTS_KEPT_MS, RESULTS_PER_LOOKUP } from "../domain/limits.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { FoundVideo } from "../domain/song.ts";
import type { PersonLookup } from "../ports/room-store.ts";
import type { PlayerSource, RoomDeps } from "./messages.ts";
import type { RoomWork } from "./room-work.ts";
import { type PlayerRefusal, runPlayerReport } from "./run-room-event.ts";

export type LookupAnswer = {
  readonly lookup: CommandId | EntryId;
  readonly videos: readonly FoundVideo[] | null; // null if the player failed
};

/** An answer to a lookup that is unknown, already answered or timed out changes nothing. */
export function receiveLookup(
  deps: RoomDeps,
  from: PlayerSource,
  answer: LookupAnswer,
): Promise<Outcome<PlayerRefusal>> {
  return runPlayerReport(deps, from, (work) => {
    const { draft } = work;
    const lookup = draft.lookups.find(({ id }) => id === answer.lookup);
    if (lookup === undefined) return;
    draft.lookups = draft.lookups.filter((pending) => pending !== lookup);
    if (lookup.kind === "mix") {
      const picked = work.room.offerAutoPick(lookup.id, answer.videos ?? []);
      if (picked.ok) work.log(picked);
      // A refused pick may try another seed, or wait if every seed has failed.
      else work.room.autoPickFailed(lookup.id);
      return;
    }
    const { id, person } = lookup;
    if (answer.videos === null) {
      work.tellPerson(person, { type: "lookup-failed", lookup: id, reason: "player-failed" });
      return;
    }
    const videos = wantedVideos(lookup, answer.videos);
    keepResults(work, lookup, videos);
    work.tellPerson(person, { type: "results", lookup: id, videos });
  });
}

function wantedVideos({ videoId }: PersonLookup, found: readonly FoundVideo[]): FoundVideo[] {
  if (videoId === null) {
    return found.filter((video) => !video.isLive).slice(0, RESULTS_PER_LOOKUP);
  }
  return found.filter((video) => video.videoId === videoId).slice(0, 1);
}

/** Songs are added only from the newest lookup, so a late answer to an older one is not kept. */
function keepResults(
  { draft, now }: RoomWork,
  { person, id, order }: PersonLookup,
  videos: readonly FoundVideo[],
): void {
  const kept = draft.results.find((result) => result.person === person);
  if (kept !== undefined && kept.order > order) return;
  const others = draft.results.filter((result) => result !== kept);
  const keptUntil = now + RESULTS_KEPT_MS;
  draft.results = [...others, { person, lookup: id, order, keptUntil, videos }];
}
