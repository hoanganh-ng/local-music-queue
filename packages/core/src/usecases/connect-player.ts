import type { PlayId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import type { Deps, PlayerSource } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

/** The play a connecting player still has, and how far it got. */
export type HeldPlay = { readonly play: PlayId } & (
  | { readonly state: "loading" }
  | { readonly state: "sounding" | "paused"; readonly atSeconds: number }
  | { readonly state: "ended" }
  | { readonly state: "failed"; readonly hadStarted: boolean; readonly why: string }
);

/** Makes this connection the speaker's only one and sends it the wanted state. */
export function connectPlayer(
  deps: Deps,
  from: PlayerSource,
  _held: HeldPlay | null,
): Promise<Outcome<"room-ended" | "not-the-player">> {
  return runRoomEvent(deps, from.room, (work): Outcome<"not-the-player"> => {
    const { room, draft } = work;
    // Only the pairing: the connection is new.
    if (from.pairing !== draft.pairing) return refuse("not-the-player");
    draft.player = from.connection;
    draft.positionReport = 0;
    const returned = room.playerReturned(null, work.now);
    // The speaker starts out lost, so its first arrival is no return.
    if (draft.hasHadPlayer) work.log(returned);
    draft.hasHadPlayer = true;
    work.commandPlayer();
    return { ok: true };
  });
}
