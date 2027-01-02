import type { EpochMs, RoomId } from "../domain/ids.ts";
import { Registry } from "../domain/registry.ts";
import type { RegistryDeps } from "./messages.ts";

export type RegistryWork = {
  registry: Registry;
  starting: Map<RoomId, EpochMs>;
  telling: Map<RoomId, EpochMs>;
  now: EpochMs;
};

/** The one path for every Registry change: load, act, and save only what changed. */
export function changeRegistry<R>(deps: RegistryDeps, act: (work: RegistryWork) => R): Promise<R> {
  return deps.registry.change((loaded) => {
    const work: RegistryWork = {
      registry: Registry.restore(loaded.registry),
      starting: new Map(loaded.starting),
      telling: new Map(loaded.telling),
      now: deps.now(),
    };
    const reply = act(work);
    // Nobody has to be led to a room that is no longer open.
    const telling = [...work.telling].filter(([id]) => isOpen(work.registry, id));
    const record = {
      registry: work.registry.toSnapshot(),
      starting: [...work.starting],
      ...(telling.length === 0 ? {} : { telling }),
    };
    // A different key order only costs one extra save.
    const isChanged = JSON.stringify(record) !== JSON.stringify(loaded);
    const due = [...record.starting, ...telling].map(([, at]) => at);
    const wakeAt = due.length === 0 ? null : Math.min(...due);
    return { save: isChanged ? record : null, wakeAt, reply };
  });
}

function isOpen(registry: Registry, id: RoomId): boolean {
  return registry.find(id)?.isSleeping === false;
}
