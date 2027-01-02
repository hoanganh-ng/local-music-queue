import type { Seen } from "../domain/open-rooms.ts";
import { changeRegistry } from "./change-registry.ts";
import { closeRoom } from "./close-room.ts";
import type { RegistryDeps } from "./messages.ts";
import { tellName } from "./tell-name.ts";

/**
 * Publishes a reserved room that was created, or releases its place. Safe to repeat. Not for
 * adapters. Answers whether the room was seen to be usable.
 */
export async function settleStart(deps: RegistryDeps, seen: Seen): Promise<boolean> {
  const { id } = seen;
  const isLive = (await deps.roomSteps.settle(seen)) === "open";
  // Before anyone can open it, so that nobody sees a room without its name.
  if (isLive) await tellName(deps, id);
  const place = await changeRegistry(deps, ({ registry, starting }) => {
    const wasStarting = starting.delete(id);
    // No longer starting means that another attempt published it after we looked: it keeps its place.
    if (!isLive && wasStarting) registry.closeRoom(id);
    return registry.toSnapshot().openRooms.rooms.find((room) => room.id === id) ?? null;
  });
  if (!isLive) return false;
  if (place === null) {
    await closeRoom(deps, seen);
    return false;
  }
  const { playerId } = place;
  // A failure is ignored because the player also learns its room when it reconnects.
  await deps.players.send(playerId, { type: "go-to-room", room: id }).catch(() => undefined);
  return true;
}
