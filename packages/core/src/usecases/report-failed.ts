import type { PlayId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { PlayerSource, RoomDeps } from "./messages.ts";
import { type PlayerRefusal, runPlayerReport } from "./run-room-event.ts";

/** Everyone in the room is shown `why` as it is, so the player's adapter must supply a safe text. */
export function reportFailed(
  deps: RoomDeps,
  from: PlayerSource,
  id: PlayId,
  why: string,
): Promise<Outcome<PlayerRefusal>> {
  return runPlayerReport(deps, from, (work) => {
    work.log(work.room.reportFailed(id, why));
  });
}
