import type { RoomId } from "../domain/ids.ts";
import { changeRegistry } from "./change-registry.ts";
import { closeRoom } from "./close-room.ts";
import type { Deps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

/**
 * Publishes a reserved room that was created, or releases its place. Safe to repeat. Not for
 * adapters. Answers whether the room was seen to be usable.
 */
export async function settleStart(deps: Deps, id: RoomId): Promise<boolean> {
  const { ok: isLive } = await runRoomEvent(deps, id, () => ({ ok: true }));
  const { hasPlace, player } = await changeRegistry(deps, ({ registry, starting }) => {
    const wasStarting = starting.delete(id);
    // No longer starting means that another attempt published it after we looked: it keeps its place.
    if (!isLive && wasStarting) registry.closeRoom(id);
    const place = registry.toSnapshot().openRooms.rooms.find((room) => room.id === id);
    return {
      hasPlace: place !== undefined,
      player: place === undefined ? null : registry.playerOf(place.ownerId),
    };
  });
  if (!isLive) return false;
  if (!hasPlace) {
    await closeRoom(deps, id);
    return false;
  }
  if (player !== null) {
    // A failure is ignored because the player also learns its room when it reconnects.
    await deps.players.send(player, { type: "go-to-room", room: id }).catch(() => undefined);
  }
  return true;
}
