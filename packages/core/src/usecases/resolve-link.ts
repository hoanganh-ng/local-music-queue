import type { Outcome } from "../domain/outcome.ts";
import type { VideoId } from "../domain/song.ts";
import { askPlayer, type LookupRefusal } from "./ask-player.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";

/** Looks up the one video a pasted link names, for the person to confirm. It adds nothing. */
export function resolveLink(
  deps: RoomDeps,
  from: MemberRequest,
  videoId: VideoId,
): Promise<Outcome<LookupRefusal>> {
  return askPlayer(deps, from, videoId, { type: "resolve", lookup: from.command, videoId });
}
