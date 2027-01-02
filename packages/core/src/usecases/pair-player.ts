import type { Code } from "../domain/code.ts";
import { type AttemptKey, type PairingId, type PersonId, pairingId } from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

// The person and attempt key come from the adapter's verified request, never from what was typed.
export type Claim = {
  readonly by: PersonId;
  readonly code: Code;
  readonly attemptKey: AttemptKey;
};

/** One more player for this person. It ends nothing. */
export function pairPlayer(
  deps: RegistryDeps,
  claim: Claim,
): Promise<
  Outcome<"too-many-attempts" | "wrong-code" | "too-many-players", { readonly pairing: PairingId }>
> {
  return changeRegistry(deps, ({ registry, now }) => {
    const pairing = pairingId(deps.newId());
    const result = registry.pair({ ...claim, pairing, now });
    if (!result.ok) {
      // Returned, not thrown, so the wrong code is counted in the same save.
      if (result.reason === "wrong-code") {
        registry.recordWrongCode("pairing", claim.attemptKey, now);
      }
      return refuse(result.reason);
    }
    return { ok: true, pairing };
  });
}
