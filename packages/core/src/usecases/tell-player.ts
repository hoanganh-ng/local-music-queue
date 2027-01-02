import type { OpenRoom } from "../domain/open-rooms.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

/**
 * Tells a waiting player that its room is open. Until that is saved as done, the Registry's wake-up
 * does it again, because the process may stop in between. Not for adapters.
 */
export async function tellPlayer(
  deps: RegistryDeps,
  { id, turn, playerId }: OpenRoom,
): Promise<void> {
  // A failure is ignored because the player also learns its room when it reconnects.
  await deps.players.send(playerId, { type: "go-to-room", room: id }).catch(() => undefined);
  const done = changeRegistry(deps, ({ registry, telling }) => {
    // Another turn has its own notice still to be sent.
    if (registry.find(id)?.room.turn === turn) telling.delete(id);
  });
  // The room is open all the same, and telling its player once more does no harm.
  await done.catch(() => undefined);
}
