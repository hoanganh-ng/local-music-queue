import type { PlayId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { Deps, PlayerSource } from "./messages.ts";
import { runPlayerReport } from "./run-room-event.ts";

export function reportStarted(
  deps: Deps,
  from: PlayerSource,
  id: PlayId,
): Promise<Outcome<"room-ended" | "not-the-player">> {
  return runPlayerReport(deps, from, (work) => {
    work.log(work.room.reportStarted(id, work.now));
  });
}
