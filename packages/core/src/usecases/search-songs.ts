import { SEARCH_TEXT_MAX } from "../domain/limits.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { askPlayer, type LookupRefusal } from "./ask-player.ts";
import type { MemberRequest, RoomDeps } from "./messages.ts";

export function searchSongs(
  deps: RoomDeps,
  from: MemberRequest,
  text: string,
): Promise<Outcome<LookupRefusal | "search-too-long">> {
  if (text.length > SEARCH_TEXT_MAX) return Promise.resolve(refuse("search-too-long"));
  return askPlayer(deps, from, null, { type: "search", lookup: from.command, text });
}
