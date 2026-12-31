import type { RoomId } from "../../src/domain/ids.ts";
import { changeRegistry } from "../../src/usecases/change-registry.ts";
import type { RegistryDeps, RoomDeps } from "../../src/usecases/messages.ts";
import { runRoomEvent } from "../../src/usecases/run-room-event.ts";

export function checkDependencies(room: RoomDeps, registry: RegistryDeps, id: RoomId): void {
  const succeed = () => ({ ok: true }) as const;
  void runRoomEvent(room, id, succeed);
  void changeRegistry(registry, succeed);
  // @ts-expect-error The Registry has no room store.
  void runRoomEvent(registry, id, succeed);
  // @ts-expect-error A room has no Registry store.
  void changeRegistry(room, succeed);
}
