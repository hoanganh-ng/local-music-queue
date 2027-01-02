import type { RoomId } from "../domain/ids.ts";
import type { Seen } from "../domain/open-rooms.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import type { Delivery } from "../ports/connections.ts";
import type { RoomChange, RoomRecord } from "../ports/room-store.ts";
import type { RoomDeps, RoomMessage } from "./messages.ts";
import { type Outgoing, RoomWork } from "./room-work.ts";

type Reply<R extends string, V extends object> = {
  readonly outcome: Outcome<R | "room-ended", V>;
  readonly outgoing: readonly Outgoing[];
  readonly isClosing: boolean;
  /** Set while the room sleeps and its place is still to be freed. */
  readonly fallsAsleep: Seen | null;
};

/** Save and announce the event before the caller attempts any cross-object cleanup. */
export async function saveAndSendRoomEvent<R extends string, V extends object>(
  deps: RoomDeps,
  id: RoomId,
  act: (work: RoomWork) => Outcome<R>,
  respond?: (record: RoomRecord) => V,
): Promise<Reply<R, V>> {
  const reply = await deps.rooms.change(id, (record) => applyEvent(deps, id, record, act, respond));
  await sendAll(deps.delivery, reply.outgoing);
  return reply;
}

function applyEvent<R extends string, V extends object>(
  deps: RoomDeps,
  id: RoomId,
  loaded: RoomRecord | null,
  act: (work: RoomWork) => Outcome<R>,
  respond?: (record: RoomRecord) => V,
): RoomChange<Reply<R, V>> {
  const ended = refuse("room-ended");
  if (loaded === null) {
    const reply = { outcome: ended, outgoing: [], isClosing: false, fallsAsleep: null };
    return { save: null, wakeAt: null, reply };
  }
  const pages = deps.connections.inRoom(id);
  const work = new RoomWork(loaded, deps.now(), deps.newId);
  // A room already closing changes nothing, but says again that it ended: the process may have
  // stopped between saving and sending.
  if (!loaded.isClosing) work.passTime();
  const result = work.draft.isClosing ? ended : act(work);
  const { record, log, isChanged, wakeAt, outgoing } = work.finish(pages);
  // Without `respond` nothing asks for V, so an empty success is all the caller can see.
  const outcome = result.ok
    ? ({ ok: true, ...respond?.(record) } as Outcome<never, V>)
    : refuse(result.reason);
  const { isClosing } = record;
  const fallsAsleep = !isClosing && record.holdsPlace === true ? { id, turn: work.turn } : null;
  const reply = { outcome, outgoing, isClosing, fallsAsleep };
  return { save: isChanged ? { record, log } : null, wakeAt, reply };
}

async function sendAll(
  delivery: Delivery<RoomMessage>,
  outgoing: readonly Outgoing[],
): Promise<void> {
  // Settled, not all: whoever cannot be reached recovers from saved state when they reconnect.
  await Promise.allSettled(outgoing.map(async ({ to, message }) => delivery.send(to, message)));
}
