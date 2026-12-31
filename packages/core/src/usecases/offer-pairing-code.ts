import { type Code, makeCode } from "../domain/code.ts";
import type { EpochMs, PlayerId } from "../domain/ids.ts";
import { CODE_ATTEMPTS, PAIRING_CODE_LENGTH } from "../domain/limits.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

/** The player asks for itself: the adapter has verified which player this is. */
export function offerPairingCode(
  deps: RegistryDeps,
  player: PlayerId,
): Promise<
  Outcome<"already-paired" | "unavailable", { readonly code: Code; readonly expiresAt: EpochMs }>
> {
  return changeRegistry(deps, ({ registry, now }) => {
    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
      const code = makeCode(deps.randomBytes(), PAIRING_CODE_LENGTH);
      if (code === null) continue;
      const offer = registry.offerPairingCode(player, code, now);
      if (offer.ok) return { ok: true, code, expiresAt: offer.expiresAt };
      if (offer.reason === "already-paired") return refuse(offer.reason);
    }
    return refuse("unavailable");
  });
}
