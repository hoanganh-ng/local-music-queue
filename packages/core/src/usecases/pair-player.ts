import type { Code } from "../domain/code.ts";
import { type AttemptKey, type PersonId, pairingId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

// The person and attempt key come from the adapter's verified request, never from what was typed.
export type Claim = {
  readonly by: PersonId;
  readonly code: Code;
  readonly attemptKey: AttemptKey;
};

/** Pairs only an owner with no player. Replacing one needs a confirmation. */
export function pairPlayer(
  deps: RegistryDeps,
  claim: Claim,
): Promise<Outcome<"too-many-attempts" | "wrong-code" | "has-player">> {
  return changeRegistry(deps, ({ registry, pairingIds, now }) => {
    const result = registry.pair({ ...claim, replace: false, now });
    if (!result.ok) {
      // Returned, not thrown, so the wrong code is counted in the same save.
      if (result.reason === "wrong-code") {
        registry.recordWrongCode("pairing", claim.attemptKey, now);
      }
      return refuse(result.reason);
    }
    pairingIds.set(claim.by, pairingId(deps.newId()));
    return { ok: true };
  });
}
