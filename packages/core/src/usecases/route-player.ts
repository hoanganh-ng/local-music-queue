import type { PairingId, PlayerId, RoomId } from "../domain/ids.ts";
import { changeRegistry } from "./change-registry.ts";
import type { Deps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

type Route = "unpaired" | "wait" | { readonly room: RoomId; readonly pairing: PairingId };

// Once, and once more after an ended room has been cleared away.
const ASKS = 2;

/** Where a player that starts up or reconnects belongs. The adapter has verified which player. */
export async function routePlayer(deps: Deps, player: PlayerId): Promise<Route> {
  for (let ask = 0; ask < ASKS; ask++) {
    const route = await readRoute(deps, player);
    if (typeof route === "string") return route;
    // The Registry can still list a room that has ended. An empty event finds out and cleans up.
    const live = await runRoomEvent(deps, route.room, () => ({ ok: true }));
    if (live.ok) return route;
  }
  return "wait";
}

function readRoute(deps: Deps, player: PlayerId): Promise<Route> {
  return changeRegistry(deps, ({ registry, pairingIds, starting }): Route => {
    const place = registry.whereToGo(player);
    if (typeof place === "string") return place;
    if (starting.has(place.id)) return "wait";
    const pairing = pairingIds.get(place.ownerId);
    if (pairing === undefined) throw new Error("An owner with a room has no pairing ID");
    return { room: place.id, pairing };
  });
}
