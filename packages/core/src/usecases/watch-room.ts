import type { RoomId } from "../domain/ids.ts";
import type { Outcome } from "../domain/outcome.ts";
import type { RoomDeps } from "./messages.ts";
import { type ScreenView, screenView } from "./room-view.ts";
import { runRoomEvent } from "./run-room-event.ts";

/** What a big screen shows. The adapter has checked that it may; watching makes nobody a member. */
export function watchRoom(
  deps: RoomDeps,
  room: RoomId,
): Promise<Outcome<"room-ended" | "room-sleeping", { readonly view: ScreenView }>> {
  return runRoomEvent(
    deps,
    room,
    () => ({ ok: true }),
    (record) => ({ view: screenView(record) }),
  );
}
