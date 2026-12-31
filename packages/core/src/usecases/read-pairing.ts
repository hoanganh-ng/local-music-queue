import type { PairingId, PersonId, RoomId } from "../domain/ids.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

/** What a confirmation page shows and sends back, so that an old one cannot act on a newer state. */
export type Confirmed = { readonly pairing: PairingId; readonly room: RoomId | null };

/** A person can read only their own pairing; null if they have none. */
export function readPairing(deps: RegistryDeps, by: PersonId): Promise<Confirmed | null> {
  return changeRegistry(deps, ({ registry, pairingIds }) => {
    const pairing = pairingIds.get(by);
    return pairing === undefined ? null : { pairing, room: registry.roomOf(by)?.id ?? null };
  });
}
