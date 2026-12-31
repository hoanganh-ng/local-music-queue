import { type Outcome, refuse } from "../domain/outcome.ts";
import { changePairing } from "./change-pairing.ts";
import type { RegistryDeps } from "./messages.ts";
import type { Claim } from "./pair-player.ts";
import type { Confirmed } from "./read-pairing.ts";

/** Ends the owner's room and pairs the player showing this code instead of the confirmed one. */
export function replacePlayer(
  deps: RegistryDeps,
  claim: Claim,
  seen: Confirmed,
): Promise<Outcome<"too-many-attempts" | "wrong-code" | "has-player" | "stale-confirmation">> {
  return changePairing(deps, claim.by, seen, (registry, now) => {
    const result = registry.pair({ ...claim, replace: true, now });
    if (result.ok) return { ok: true, former: result.replaced };
    if (result.reason === "wrong-code") registry.recordWrongCode("pairing", claim.attemptKey, now);
    return refuse(result.reason);
  });
}
