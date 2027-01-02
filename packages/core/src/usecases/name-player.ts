import type { PairingId, PersonId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { PlayerName } from "../domain/player-name.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

/** Null takes the name away. The adapter has verified the person. */
export function namePlayer(
  deps: RegistryDeps,
  by: PersonId,
  pairing: PairingId,
  name: PlayerName | null,
): Promise<Outcome<"no-such-speaker">> {
  return changeRegistry(deps, ({ registry }) => registry.namePlayer(by, pairing, name));
}
