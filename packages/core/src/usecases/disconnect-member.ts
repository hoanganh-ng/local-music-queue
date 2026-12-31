import type { ConnectionId, PersonId, RoomId } from "../domain/ids.ts";
import type { RoomDeps } from "./messages.ts";
import { runRoomEvent } from "./run-room-event.ts";

/** The closed page of a member. The adapter may still list it as open. */
export type ClosedPage = {
  readonly room: RoomId;
  readonly person: PersonId;
  readonly connection: ConnectionId;
};

/** The person has left only when none of their other pages is open. */
export async function disconnectMember(deps: RoomDeps, closed: ClosedPage): Promise<void> {
  await runRoomEvent(deps, closed.room, ({ room, now }) => {
    const isStillHere = deps.connections
      .inRoom(closed.room)
      .some(({ id, person }) => person === closed.person && id !== closed.connection);
    if (!isStillHere) room.leave(closed.person, now);
    return { ok: true };
  });
}
