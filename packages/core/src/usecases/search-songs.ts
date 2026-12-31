import type { Outcome } from "../domain/outcome.ts";
import { askPlayer, type LookupRefusal } from "./ask-player.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";

export function searchSongs(
  deps: RoomDeps,
  from: MemberRequest,
  text: string,
): Promise<Outcome<LookupRefusal>> {
  return askPlayer(deps, from, null, { type: "search", lookup: from.command, text });
}
