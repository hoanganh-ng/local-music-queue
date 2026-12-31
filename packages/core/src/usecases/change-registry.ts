import type { EpochMs, PairingId, PersonId, RoomId } from "../domain/ids.ts";
import { Registry } from "../domain/registry.ts";
import type { RegistryDeps } from "./messages.ts";

export type RegistryWork = {
  registry: Registry;
  pairingIds: Map<PersonId, PairingId>;
  starting: Map<RoomId, EpochMs>;
  now: EpochMs;
};

/** The one path for every Registry change: load, act, and save only what changed. */
export function changeRegistry<R>(deps: RegistryDeps, act: (work: RegistryWork) => R): Promise<R> {
  return deps.registry.change((loaded) => {
    const work: RegistryWork = {
      registry: Registry.restore(loaded.registry),
      pairingIds: new Map(loaded.pairingIds),
      starting: new Map(loaded.starting),
      now: deps.now(),
    };
    const reply = act(work);
    const record = {
      registry: work.registry.toSnapshot(),
      pairingIds: [...work.pairingIds],
      starting: [...work.starting],
    };
    // A different key order only costs one extra save.
    const isChanged = JSON.stringify(record) !== JSON.stringify(loaded);
    const wakeAt = work.starting.size === 0 ? null : Math.min(...work.starting.values());
    return { save: isChanged ? record : null, wakeAt, reply };
  });
}
