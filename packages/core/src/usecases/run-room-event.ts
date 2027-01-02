import type { RoomId } from "../domain/ids.ts";
import { COMMANDS_REMEMBERED } from "../domain/limits.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import type { RoomRecord } from "../ports/room-store.ts";
import { finishClosing } from "./finish-closing.ts";
import { finishSleeping } from "./finish-sleeping.ts";
import type { MemberRequest, PlayerSource, RoomDeps } from "./messages.ts";
import type { RoomWork } from "./room-work.ts";
import { saveAndSendRoomEvent } from "./save-room-event.ts";

/** The one path for what happens in an open room. A sleeping one refuses it before `act`. */
export function runRoomEvent<R extends string, V extends object>(
  deps: RoomDeps,
  id: RoomId,
  act: (work: RoomWork) => Outcome<R>,
  respond?: (record: RoomRecord) => V,
): Promise<Outcome<R | "room-ended" | "room-sleeping", V>> {
  const awake = (work: RoomWork): Outcome<R | "room-sleeping"> =>
    work.isAsleep ? refuse("room-sleeping") : act(work);
  return runAnyRoomEvent(deps, id, awake, respond);
}

/**
 * The one path for every room event: load, pass time, act, save, and only then tell and clean up.
 * For what may also happen while the room sleeps.
 */
export async function runAnyRoomEvent<R extends string, V extends object>(
  deps: RoomDeps,
  id: RoomId,
  act: (work: RoomWork) => Outcome<R>,
  respond?: (record: RoomRecord) => V,
): Promise<Outcome<R | "room-ended", V>> {
  const reply = await saveAndSendRoomEvent(deps, id, act, respond);
  // A failure is ignored because the room's saved wake-up repeats this.
  if (reply.isClosing) await finishClosing(deps, id).catch(() => undefined);
  if (reply.fallsAsleep !== null) {
    await finishSleeping(deps, reply.fallsAsleep).catch(() => undefined);
  }
  return reply.outcome;
}

export type MemberRefusal = "room-ended" | "room-sleeping" | "not-a-member" | "stale-confirmation";

export function runMemberAction<R extends string>(
  deps: RoomDeps,
  from: MemberRequest,
  act: (work: RoomWork) => Outcome<R>,
): Promise<Outcome<R | MemberRefusal>> {
  return runRoomEvent(deps, from.room, memberAction(deps, from, act));
}

/** For what a member may also do while the room sleeps. */
export function runAnyMemberAction<R extends string>(
  deps: RoomDeps,
  from: MemberRequest,
  act: (work: RoomWork) => Outcome<R>,
): Promise<Outcome<R | Exclude<MemberRefusal, "room-sleeping">>> {
  return runAnyRoomEvent(deps, from.room, memberAction(deps, from, act));
}

function memberAction<R extends string>(
  deps: RoomDeps,
  from: MemberRequest,
  act: (work: RoomWork) => Outcome<R>,
) {
  return (work: RoomWork): Outcome<R | "not-a-member" | "stale-confirmation"> => {
    const isTheirPage = deps.connections
      .inRoom(from.room)
      .some((page) => page.id === from.connection && page.person === from.person);
    if (!isTheirPage || work.room.roleOf(from.person) === null) return refuse("not-a-member");
    // First of all, so that what was asked before a sleep neither acts nor counts as activity now.
    if (from.turn !== work.turn) return refuse("stale-confirmation");
    if (work.draft.commands.includes(from.command)) {
      work.tellView(from.connection, from.person);
      return { ok: true };
    }
    if (!work.isAsleep) work.log(work.room.noteActivity(work.now));
    const outcome = act(work);
    if (outcome.ok) {
      work.draft.commands = [...work.draft.commands, from.command].slice(-COMMANDS_REMEMBERED);
    }
    return outcome;
  };
}

export function runPlayerReport(
  deps: RoomDeps,
  from: PlayerSource,
  act: (work: RoomWork) => void,
): Promise<Outcome<PlayerRefusal>> {
  return runRoomEvent(deps, from.room, (work): Outcome<"not-the-player"> => {
    const { pairing, player } = work.draft;
    if (from.pairing !== pairing || from.connection !== player) return refuse("not-the-player");
    act(work);
    return { ok: true };
  });
}

export type PlayerRefusal = "room-ended" | "room-sleeping" | "not-the-player";
