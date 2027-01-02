import type { RoomId } from "../domain/ids.ts";
import type { PlayerName } from "../domain/player-name.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

/**
 * The only way a name reaches a room. It is read again after it was sent, so that of two calls at
 * once the one that arrives last leaves the newest name behind. Not for adapters.
 */
export async function tellName(deps: RegistryDeps, room: RoomId): Promise<void> {
  let name = await readName(deps, room);
  for (let told: typeof name; name !== undefined && name !== told; ) {
    told = name;
    await deps.roomSteps.rename(room, told);
    name = await readName(deps, room);
  }
}

/** Undefined once the room has no place. */
function readName(deps: RegistryDeps, room: RoomId): Promise<PlayerName | null | undefined> {
  return changeRegistry(deps, ({ registry }) => registry.nameOf(room));
}
