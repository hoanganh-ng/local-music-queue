import type { RoomId } from "../domain/ids.ts";
import { COMMANDS_REMEMBERED } from "../domain/limits.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import type { Delivery } from "../ports/connections.ts";
import type { RoomChange, RoomRecord } from "../ports/room-store.ts";
import { finishClosing } from "./finish-closing.ts";
import type { MemberRequest, PlayerSource, RoomDeps, RoomMessage } from "./messages.ts";
import { type Outgoing, RoomWork } from "./room-work.ts";

type Reply<R extends string, V extends object> = {
  readonly outcome: Outcome<R | "room-ended", V>;
  readonly outgoing: readonly Outgoing[];
  readonly isClosing: boolean;
};

/** The one path for every room event: load, pass time, act, save, and only then tell and clean up. */
export async function runRoomEvent<R extends string, V extends object>(
  deps: RoomDeps,
  id: RoomId,
  act: (work: RoomWork) => Outcome<R>,
  respond?: (record: RoomRecord) => V,
): Promise<Outcome<R | "room-ended", V>> {
  const { outcome, isClosing } = await saveAndSendRoomEvent(deps, id, act, respond);
  // A failure is ignored because the room's saved wake-up repeats this.
  if (isClosing) await finishClosing(deps, id).catch(() => undefined);
  return outcome;
}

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

export function runMemberAction<R extends string>(
  deps: RoomDeps,
  from: MemberRequest,
  act: (work: RoomWork) => Outcome<R>,
): Promise<Outcome<R | "room-ended" | "not-a-member">> {
  return runRoomEvent(deps, from.room, (work): Outcome<R | "not-a-member"> => {
    const isTheirPage = deps.connections
      .inRoom(from.room)
      .some((page) => page.id === from.connection && page.person === from.person);
    if (!isTheirPage || work.room.roleOf(from.person) === null) return refuse("not-a-member");
    if (work.draft.commands.includes(from.command)) {
      work.tellView(from.connection, from.person);
      return { ok: true };
    }
    work.log(work.room.noteActivity(work.now));
    const outcome = act(work);
    if (outcome.ok) {
      work.draft.commands = [...work.draft.commands, from.command].slice(-COMMANDS_REMEMBERED);
    }
    return outcome;
  });
}

export function runPlayerReport(
  deps: RoomDeps,
  from: PlayerSource,
  act: (work: RoomWork) => void,
): Promise<Outcome<"room-ended" | "not-the-player">> {
  return runRoomEvent(deps, from.room, (work): Outcome<"not-the-player"> => {
    const { pairing, player } = work.draft;
    if (from.pairing !== pairing || from.connection !== player) return refuse("not-the-player");
    act(work);
    return { ok: true };
  });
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
    const reply = { outcome: ended, outgoing: [], isClosing: false };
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
  const reply = { outcome, outgoing, isClosing: record.isClosing };
  return { save: isChanged ? { record, log } : null, wakeAt, reply };
}

async function sendAll(
  delivery: Delivery<RoomMessage>,
  outgoing: readonly Outgoing[],
): Promise<void> {
  // Settled, not all: whoever cannot be reached recovers from saved state when they reconnect.
  await Promise.allSettled(outgoing.map(async ({ to, message }) => delivery.send(to, message)));
}
