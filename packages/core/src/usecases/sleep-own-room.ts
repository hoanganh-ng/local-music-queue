import type { Seen } from "../domain/open-rooms.ts";
import { refuse } from "../domain/outcome.ts";
import { finishSleeping } from "./finish-sleeping.ts";
import type { RoomDeps } from "./messages.ts";
import { saveAndSendRoomEvent } from "./save-room-event.ts";

/** "asleep" only if this step put the room to sleep, and only once its place is free. */
export async function sleepOwnRoom(
  deps: RoomDeps,
  seen: Seen,
): Promise<"asleep" | "stale" | "gone"> {
  const { outcome, fallsAsleep } = await saveAndSendRoomEvent(deps, seen.id, (work) => {
    if (work.isAsleep || work.turn !== seen.turn) return refuse("stale");
    work.fallAsleep();
    return { ok: true };
  });
  if (!outcome.ok) return outcome.reason === "stale" ? "stale" : "gone";
  if (fallsAsleep === null) throw new Error("The room is not falling asleep");
  // Try once more before making the caller wait for the saved wake-up.
  const finish = () => finishSleeping(deps, fallsAsleep);
  return (await finish().catch(finish)) ? "asleep" : "gone";
}
