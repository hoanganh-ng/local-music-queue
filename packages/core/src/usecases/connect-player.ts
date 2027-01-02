import type { PlayId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import type { PlayerSource, RoomDeps } from "./messages.ts";
import type { RoomWork } from "./room-work.ts";
import { type PlayerRefusal, runRoomEvent } from "./run-room-event.ts";

/** The play a connecting player still has, and how far it got. Everyone is shown `why` as it is. */
export type HeldPlay = { readonly play: PlayId } & (
  | { readonly state: "loading" }
  | { readonly state: "sounding" | "paused"; readonly atSeconds: number }
  | { readonly state: "ended" }
  | { readonly state: "failed"; readonly hadStarted: boolean; readonly why: string }
);

/** Which turn the player was let into. Its first word counts only there. */
export type ArrivingPlayer = PlayerSource & { readonly turn: number };

/** Makes this connection the speaker's only one and sends it the wanted state. */
export function connectPlayer(
  deps: RoomDeps,
  from: ArrivingPlayer,
  held: HeldPlay | null,
): Promise<Outcome<PlayerRefusal>> {
  return runRoomEvent(deps, from.room, (work): Outcome<"not-the-player" | "room-ended"> => {
    const { room, draft } = work;
    // Only the pairing: the connection is new.
    if (from.pairing !== draft.pairing) return refuse("not-the-player");
    // That turn is over, and the Registry tells the player where it belongs now.
    if (from.turn !== work.turn) return refuse("room-ended");
    draft.player = from.connection;
    draft.positionReport = 0;
    if (held !== null) catchUp(work, held);
    const isKept = held !== null && held.state !== "loading";
    const returned = room.playerReturned(isKept ? held.play : null, work.now);
    // The speaker starts out lost, so its first arrival is no return.
    if (draft.hasHadPlayer) work.log(returned);
    draft.hasHadPlayer = true;
    if (held?.state === "sounding" || held?.state === "paused") {
      room.reportPosition(held.play, held.atSeconds, work.now);
    }
    work.commandPlayer();
    return { ok: true };
  });
}

/** Before the return, which would otherwise ask again for a song that has started or finished. */
function catchUp(work: RoomWork, held: HeldPlay): void {
  const { room, now } = work;
  const hasStarted = held.state === "failed" ? held.hadStarted : held.state !== "loading";
  if (hasStarted) work.log(room.reportStarted(held.play, now));
  if (held.state === "ended") work.log(room.reportEnded(held.play));
  if (held.state === "failed") work.log(room.reportFailed(held.play, held.why));
}
