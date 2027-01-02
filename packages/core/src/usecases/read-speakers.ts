import type { Code } from "../domain/code.ts";
import type { PairingId, PersonId, RoomId } from "../domain/ids.ts";
import type { OpenRoom } from "../domain/open-rooms.ts";
import type { PlayerName } from "../domain/player-name.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";
import { shownRoom } from "./shown-room.ts";

export type Speaker = {
  readonly pairing: PairingId;
  readonly name: PlayerName | null;
  readonly isWaiting: boolean;
  readonly room: Shown | null;
  readonly sleeping: Shown | null; // one of the two at most
};

type Shown = { readonly id: RoomId; readonly code: Code; readonly turn: number };

/** This person's own speakers, in the order they were paired. A reading changes nothing. */
export function readSpeakers(deps: RegistryDeps, by: PersonId): Promise<readonly Speaker[]> {
  return changeRegistry(deps, ({ registry, starting }) =>
    registry.playersOf(by).map((paired) => {
      const { pairing, name, playerId } = paired;
      const found = registry.roomOn(paired);
      const shown = shownRoom(found, starting);
      const isAsleep = shown?.isSleeping === true;
      return {
        pairing,
        name,
        // A player in a room is not waiting at the Registry, even if a stale socket remains.
        isWaiting: (found === null || isAsleep) && deps.players.isOnline(playerId),
        room: shown === null || isAsleep ? null : cardOf(shown.room),
        sleeping: shown === null || !isAsleep ? null : cardOf(shown.room),
      };
    }),
  );
}

function cardOf({ id, code, turn }: OpenRoom): Shown {
  return { id, code, turn };
}
