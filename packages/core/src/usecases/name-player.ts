import type { PairingId, PersonId, RoomId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { PlayerName } from "../domain/player-name.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";
import { tellName } from "./tell-name.ts";

/**
 * Null takes the name away. Rejects if the room could not be told. The name is saved then, and
 * giving it once more tells the room. The adapter has verified the person.
 */
export async function namePlayer(
  deps: RegistryDeps,
  by: PersonId,
  pairing: PairingId,
  name: PlayerName | null,
): Promise<Outcome<"no-such-speaker">> {
  const named = await changeRegistry(
    deps,
    ({ registry }): Outcome<"no-such-speaker", { readonly room: RoomId | null }> => {
      const result = registry.namePlayer(by, pairing, name);
      if (!result.ok) return result;
      const paired = registry.findPlayer(by, pairing);
      return {
        ok: true,
        room: paired === null ? null : (registry.roomOn(paired)?.room.id ?? null),
      };
    },
  );
  if (!named.ok) return named;
  if (named.room !== null) await tellName(deps, named.room);
  return { ok: true };
}
