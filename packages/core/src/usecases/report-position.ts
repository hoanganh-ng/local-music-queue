import type { PlayId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { PlayerSource, RoomDeps } from "./messages.ts";
import { type PlayerRefusal, runPlayerReport } from "./run-room-event.ts";

/** The number rises within one player connection, so a repeated or older report is recognised. */
export type PositionReport = {
  readonly play: PlayId;
  readonly seconds: number;
  readonly number: number;
};

export function reportPosition(
  deps: RoomDeps,
  from: PlayerSource,
  at: PositionReport,
): Promise<Outcome<PlayerRefusal>> {
  return runPlayerReport(deps, from, ({ room, draft, now }) => {
    if (at.number <= draft.positionReport) return;
    room.reportPosition(at.play, at.seconds, now);
    // The room ignored a report for any other play, so its number does not count either.
    if (room.toSnapshot().playback.current?.id === at.play) draft.positionReport = at.number;
  });
}
