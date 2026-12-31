import type { RoomId } from "../domain/ids.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

export function releasePlace(deps: RegistryDeps, id: RoomId): Promise<void> {
  return changeRegistry(deps, ({ registry, starting }) => {
    registry.closeRoom(id);
    starting.delete(id);
  });
}
