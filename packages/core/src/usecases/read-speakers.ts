import type { Code } from "../domain/code.ts";
import type { PairingId, PersonId, RoomId } from "../domain/ids.ts";
import type { PlayerName } from "../domain/player-name.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

export type Speaker = {
  readonly pairing: PairingId;
  readonly name: PlayerName | null;
  readonly isWaiting: boolean;
  readonly room: { readonly id: RoomId; readonly code: Code } | null;
};

/** This person's own speakers, in the order they were paired. A reading changes nothing. */
export function readSpeakers(deps: RegistryDeps, by: PersonId): Promise<readonly Speaker[]> {
  return changeRegistry(deps, ({ registry, starting }) =>
    registry.playersOf(by).map((paired) => {
      const { pairing, name, playerId } = paired;
      const found = registry.roomOn(paired);
      const open = found === null || found.isSleeping ? null : found.room;
      return {
        pairing,
        name,
        // A player in a room is not waiting at the Registry, even if a stale socket remains.
        isWaiting: open === null && deps.players.isOnline(playerId),
        // Nobody can open a room that is still starting.
        room: open === null || starting.has(open.id) ? null : { id: open.id, code: open.code },
      };
    }),
  );
}
