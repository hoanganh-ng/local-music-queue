import type { PairingId, PlayerId, RoomId } from "../domain/ids.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

type Route = "unpaired" | "wait" | { readonly room: RoomId; readonly pairing: PairingId };

// Once, and once more after an ended room has been cleared away.
const ASKS = 2;

/** Where a player that starts up or reconnects belongs. The adapter has verified which player. */
export async function routePlayer(deps: RegistryDeps, player: PlayerId): Promise<Route> {
  for (let ask = 0; ask < ASKS; ask++) {
    const route = await readRoute(deps, player);
    if (typeof route === "string") return route;
    // The Registry can still list a room that has ended.
    if (await deps.roomSteps.isLive(route.room)) return route;
  }
  return "wait";
}

function readRoute(deps: RegistryDeps, player: PlayerId): Promise<Route> {
  return changeRegistry(deps, ({ registry, starting }): Route => {
    const place = registry.whereToGo(player);
    if (typeof place === "string") return place;
    const { room, pairing } = place;
    return starting.has(room.id) ? "wait" : { room: room.id, pairing };
  });
}
