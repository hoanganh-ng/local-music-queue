import type { PlayId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { Deps, PlayerSource } from "./messages.ts";
import { runPlayerReport } from "./run-room-event.ts";

/** Everyone in the room is shown `why` as it is, so the player's adapter must supply a safe text. */
export function reportFailed(
  deps: Deps,
  from: PlayerSource,
  id: PlayId,
  why: string,
): Promise<Outcome<"room-ended" | "not-the-player">> {
  return runPlayerReport(deps, from, (work) => {
    work.log(work.room.reportFailed(id, why));
  });
}
