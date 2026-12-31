import type { PersonId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import { changePairing } from "./change-pairing.ts";
import type { RegistryDeps } from "./messages.ts";
import type { Confirmed } from "./read-pairing.ts";

/** Ends the owner's room and frees their player. The adapter has verified the person. */
export function unpairPlayer(
  deps: RegistryDeps,
  by: PersonId,
  seen: Confirmed,
): Promise<Outcome<"stale-confirmation">> {
  return changePairing(deps, by, seen, (registry) => ({
    ok: true,
    former: registry.unpair(by).unpaired,
  }));
}
