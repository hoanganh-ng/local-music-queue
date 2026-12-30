import type { Code } from "../domain/code.ts";
import type { AttemptKey, RoomId } from "../domain/ids.ts";
import type { Profile } from "../domain/members.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { changeRegistry } from "./change-registry.ts";
import type { Deps } from "./messages.ts";
import { type RoomView, roomView } from "./room-view.ts";
import { runRoomEvent } from "./run-room-event.ts";

// The profile and attempt key come from the adapter's verified request, never from what was typed.
export type Join = {
  readonly code: Code;
  readonly attemptKey: AttemptKey;
  readonly profile: Profile;
};

/** Every code that leads nowhere gets the same answer and is counted once. */
export async function joinRoom(
  deps: Deps,
  request: Join,
): Promise<
  Outcome<"too-many-attempts" | "no-such-room", { readonly room: RoomId; readonly view: RoomView }>
> {
  const found = await findRoom(deps, request);
  if (!found.ok) return found;
  const { room } = found;
  const entered = await enter(deps, room, request.profile);
  if (entered.ok) return { ok: true, room, view: entered.view };
  // The room had ended, or ended just now, while the Registry still listed it.
  await changeRegistry(deps, ({ registry, now }) => {
    registry.recordWrongCode("room", request.attemptKey, now);
  });
  return refuse("no-such-room");
}

function findRoom(
  deps: Deps,
  { code, attemptKey }: Join,
): Promise<Outcome<"too-many-attempts" | "no-such-room", { readonly room: RoomId }>> {
  return changeRegistry(deps, ({ registry, starting, now }) => {
    const found = registry.findRoom(code, attemptKey, now);
    if (found.ok && !starting.has(found.room.id)) return { ok: true, room: found.room.id };
    if (!found.ok && found.reason === "too-many-attempts") return refuse(found.reason);
    // Returned, not thrown, so the wrong code is counted in the same save.
    registry.recordWrongCode("room", attemptKey, now);
    return refuse("no-such-room");
  });
}

function enter(
  deps: Deps,
  id: RoomId,
  profile: Profile,
): Promise<Outcome<"room-ended", { readonly view: RoomView }>> {
  let at = 0; // the event's one clock reading, for the answer
  return runRoomEvent(
    deps,
    id,
    (work) => {
      at = work.now;
      work.log(work.room.noteActivity(at));
      work.log(work.room.arrive(profile, at));
      const isHere = deps.connections.inRoom(id).some(({ person }) => person === profile.id);
      if (!isHere) work.room.leave(profile.id, at); // here only once a page connects
      return { ok: true };
    },
    (record) => ({ view: roomView(record, profile.id, at) }),
  );
}
