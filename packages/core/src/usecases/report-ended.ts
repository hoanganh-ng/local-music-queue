import type { PlayId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { PlayerSource, RoomDeps } from "./messages.ts";
import { type PlayerRefusal, runPlayerReport } from "./run-room-event.ts";

export function reportEnded(
  deps: RoomDeps,
  from: PlayerSource,
  id: PlayId,
): Promise<Outcome<PlayerRefusal>> {
  return runPlayerReport(deps, from, (work) => {
    work.log(work.room.reportEnded(id));
  });
}
