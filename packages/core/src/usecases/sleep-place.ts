import type { Seen } from "../domain/open-rooms.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

/** Frees the place of a room that fell asleep. False if the Registry does not know the room. */
export function sleepPlace(deps: RegistryDeps, asleep: Seen): Promise<boolean> {
  return changeRegistry(deps, ({ registry, starting }) => {
    registry.sleepRoom(asleep);
    const found = registry.find(asleep.id);
    if (found?.isSleeping) starting.delete(asleep.id);
    return found !== null;
  });
}
