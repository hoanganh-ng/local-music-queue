import type { Code } from "../domain/code.ts";
import type { PairingId, PersonId, RoomId } from "../domain/ids.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

export type Speaker = {
  readonly isPaired: boolean;
  readonly isWaiting: boolean;
  readonly room: { readonly id: RoomId; readonly code: Code } | null;
  readonly pairing: PairingId | null;
};

/** What Home needs about this person's speaker. A reading does not change the Registry. */
export function readSpeaker(deps: RegistryDeps, by: PersonId): Promise<Speaker> {
  return changeRegistry(deps, ({ registry, pairingIds }) => {
    const player = registry.playerOf(by);
    const open = registry.roomOf(by);
    const room = open === null ? null : { id: open.id, code: open.code };
    return {
      isPaired: player !== null,
      // A player in a room is not waiting at the Registry, even if a stale socket remains.
      isWaiting: player !== null && room === null && deps.players.isOnline(player),
      room,
      pairing: pairingIds.get(by) ?? null,
    };
  });
}
