import type { Outcome } from "../domain/outcome.ts";
import type { PlayerSource, RoomDeps } from "./messages.ts";
import { runPlayerReport } from "./run-room-event.ts";

/** A connection that has since been replaced is refused, so it cannot take the speaker offline. */
export function disconnectPlayer(
  deps: RoomDeps,
  from: PlayerSource,
): Promise<Outcome<"room-ended" | "not-the-player">> {
  return runPlayerReport(deps, from, (work) => {
    work.draft.player = null;
    work.log(work.room.playerLost(work.now));
  });
}
