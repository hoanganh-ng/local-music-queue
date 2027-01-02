import type { Code } from "../domain/code.ts";
import type { AttemptKey, RoomId } from "../domain/ids.ts";
import type { Profile } from "../domain/members.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { changeRegistry } from "./change-registry.ts";
import type { RegistryDeps } from "./messages.ts";

// The profile and attempt key come from the adapter's verified request, never from what was typed.
export type Join = {
  readonly code: Code;
  readonly attemptKey: AttemptKey;
  readonly profile: Profile;
};

/**
 * Every code that leads nowhere gets the same answer and is counted once. Someone new to a sleeping
 * room is told that it sleeps.
 */
export async function joinRoom(
  deps: RegistryDeps,
  request: Join,
): Promise<
  Outcome<"too-many-attempts" | "no-such-room" | "room-sleeping", { readonly room: RoomId }>
> {
  const found = await findRoom(deps, request);
  if (!found.ok) return found;
  const { room } = found;
  const entered = await deps.roomSteps.admit(room, request.profile);
  if (entered === "in") return { ok: true, room };
  if (entered === "sleeping") return refuse("room-sleeping"); // the code was right
  // The room had ended, or ended just now, while the Registry still listed it.
  await changeRegistry(deps, ({ registry, now }) => {
    registry.recordWrongCode("room", request.attemptKey, now);
  });
  return refuse("no-such-room");
}

function findRoom(
  deps: RegistryDeps,
  { code, attemptKey }: Join,
): Promise<Outcome<"too-many-attempts" | "no-such-room", { readonly room: RoomId }>> {
  return changeRegistry(deps, ({ registry, starting, now }) => {
    const found = registry.findRoom(code, attemptKey, now);
    // A room that is being woken is there already. Only a new one is unknown until it is published.
    const isUsable = found.ok && (found.room.turn > 1 || !starting.has(found.room.id));
    if (isUsable) return { ok: true, room: found.room.id };
    if (!found.ok && found.reason === "too-many-attempts") return refuse(found.reason);
    // Returned, not thrown, so the wrong code is counted in the same save.
    registry.recordWrongCode("room", attemptKey, now);
    return refuse("no-such-room");
  });
}
