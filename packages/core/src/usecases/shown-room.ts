import type { EpochMs, RoomId } from "../domain/ids.ts";
import type { FoundRoom } from "../domain/open-rooms.ts";

/**
 * What the owner is shown of the room on a speaker, and may act on. Nobody can open one that is
 * still starting or being woken, so until then it counts as what it was before.
 */
export function shownRoom(
  found: FoundRoom | null,
  starting: ReadonlyMap<RoomId, EpochMs>,
): FoundRoom | null {
  if (found === null || !starting.has(found.room.id)) return found;
  const turn = found.room.turn - 1;
  return turn === 0 ? null : { room: { ...found.room, turn }, isSleeping: true };
}
