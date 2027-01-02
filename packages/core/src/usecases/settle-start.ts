import { CLEANUP_RETRY_MS } from "../domain/limits.ts";
import type { OpenRoom, Seen } from "../domain/open-rooms.ts";
import { changeRegistry, type RegistryWork } from "./change-registry.ts";
import { closeRoom } from "./close-room.ts";
import type { RegistryDeps } from "./messages.ts";
import { tellName } from "./tell-name.ts";
import { tellPlayer } from "./tell-player.ts";

/**
 * Publishes a reserved room that is open in its turn. Otherwise its place is free again: the room
 * sleeps on, or was never there. Safe to repeat, and an answer that comes late changes nothing. Not
 * for adapters. Answers whether the room was seen to be usable.
 */
export async function settleStart(deps: RegistryDeps, reserved: Seen): Promise<boolean> {
  const state = await deps.roomSteps.settle(reserved);
  // Before anyone can open it, so that nobody sees a room without its name.
  if (state === "open") await tellName(deps, reserved.id);
  const place = await changeRegistry(deps, (work) => settle(work, reserved, state));
  if (state !== "open") return false;
  if (place === "unknown") {
    await closeRoom(deps, reserved);
    return false;
  }
  if (place === "moved-on") return false;
  await tellPlayer(deps, place);
  return true;
}

function settle(
  { registry, starting, telling, now }: RegistryWork,
  { id, turn }: Seen,
  state: "open" | "asleep" | "gone",
): OpenRoom | "unknown" | "moved-on" {
  const found = registry.find(id);
  if (found === null) {
    starting.delete(id);
    return "unknown";
  }
  if (found.room.turn !== turn) return "moved-on";
  // No longer starting means that another attempt published it after we looked.
  const wasStarting = starting.delete(id);
  if (state === "asleep") registry.sleepRoom({ id, turn: turn + 1 });
  else if (state === "gone") {
    if (wasStarting) registry.closeRoom(id);
  } else if (wasStarting) telling.set(id, now + CLEANUP_RETRY_MS);
  return found.room;
}
