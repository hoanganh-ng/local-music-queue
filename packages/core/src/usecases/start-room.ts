import { makeCode } from "../domain/code.ts";
import { type PairingId, type PersonId, type RoomId, roomId } from "../domain/ids.ts";
import { CLEANUP_RETRY_MS, CODE_ATTEMPTS, ROOM_CODE_LENGTH } from "../domain/limits.ts";
import type { Profile } from "../domain/members.ts";
import { isSameSeen, type OpenRoom, type Seen } from "../domain/open-rooms.ts";
import { type Outcome, type Refused, refuse } from "../domain/outcome.ts";
import { changeRegistry } from "./change-registry.ts";
import { closeRoom } from "./close-room.ts";
import type { RegistryDeps } from "./messages.ts";
import { settleStart } from "./settle-start.ts";
import { shownRoom } from "./shown-room.ts";
import { sleepPlace } from "./sleep-place.ts";

/** What the button stood beside, and what its person agreed to. */
export type Wanted = {
  readonly pairing: PairingId;
  readonly wakes: Seen | null; // the sleeping room on this speaker
  readonly sleeps: Seen | null; // the open room on another of their speakers
};

type Reserved = {
  readonly place: OpenRoom;
  readonly pairing: PairingId;
  readonly state: "new" | "starting" | "waking" | "published";
};
type InTheWay = Refused<"other-room-open"> & {
  readonly room: Seen;
  readonly isStarting: boolean;
};
type NotReserved = "no-such-speaker" | "stale-confirmation" | "player-offline" | "service-full";
type NotStarted = NotReserved | "other-room-open" | "start-failed" | "start-failed-after-sleep";

/**
 * Answers the room on the owner's chosen speaker. If none is open there, the sleeping one is woken
 * or a new one started, but only if the owner saw what is there. Another speaker's room falls asleep
 * first, if it is the one that `sleeps` names and the chosen speaker is online. Rejects if it is not
 * known how that went. The adapter has verified the owner.
 */
export async function startRoom(
  deps: RegistryDeps,
  owner: Profile,
  wanted: Wanted,
): Promise<Outcome<NotStarted, { readonly room: RoomId }>> {
  // Put to sleep by this request, so from then on nothing else is.
  let hasSlept = false;
  const failed = () => refuse(hasSlept ? "start-failed-after-sleep" : "start-failed");
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const sleeps = hasSlept ? null : wanted.sleeps;
    const reserved = await reserve(deps, owner.id, { ...wanted, sleeps });
    if (!reserved.ok) {
      if (reserved.reason === "code-taken") continue;
      if (reserved.reason !== "other-room-open") {
        return hasSlept ? failed() : refuse(reserved.reason);
      }
      const other = await makeWay(deps, reserved, sleeps);
      if (other === "stays") return refuse("other-room-open");
      if (other === "changed") return refuse("stale-confirmation");
      if (other === "asleep") hasSlept = true;
      continue;
    }
    try {
      const result = await open(deps, owner, reserved);
      if (result === "open") return { ok: true, room: reserved.place.id };
      if (result === "failed") return failed();
    } catch (error) {
      // Saved wake-ups finish the work, so the room may still open.
      if (hasSlept) throw error;
      return failed();
    }
  }
  return failed();
}

/** `sleeps` is this very room, or null if the owner has not agreed to anything. */
async function makeWay(
  deps: RegistryDeps,
  { room, isStarting }: InTheWay,
  sleeps: Seen | null,
): Promise<"stays" | "asleep" | "changed" | "look-again"> {
  if (isStarting) {
    await settleStart(deps, room);
    return "look-again";
  }
  if (sleeps === null) return (await isStillOpen(deps, room)) ? "stays" : "look-again";
  if ((await deps.roomSteps.sleep(room)) === "asleep") return "asleep";
  await isStillOpen(deps, room); // puts it where it belongs
  return "changed";
}

/** Asks a published room. One that has fallen asleep or ended by itself gives its place back. */
async function isStillOpen(deps: RegistryDeps, place: Seen): Promise<boolean> {
  const state = await deps.roomSteps.settle(place);
  if (state === "asleep") await sleepPlace(deps, { ...place, turn: place.turn + 1 });
  if (state === "gone") await closeRoom(deps, place);
  return state === "open";
}

/**
 * Only the attempt that reserved a room ID creates that room, so an ID that was ever published
 * cannot be created again, however late a call arrives. A waking may be asked for again. "gone" means
 * that the room is not open or that another attempt settled it, so the owner may begin again.
 */
async function open(
  deps: RegistryDeps,
  owner: Profile,
  reserved: Reserved,
): Promise<"open" | "gone" | "failed"> {
  const { place, pairing, state } = reserved;
  if (state === "published") return (await isStillOpen(deps, place)) ? "open" : "gone";
  if (state === "starting") return (await settleStart(deps, place)) ? "open" : "gone";
  const { create, wake } = deps.roomSteps;
  const [asked] = await Promise.allSettled([
    state === "new" ? create({ place, owner, pairing }) : wake(place, owner.id),
  ]);
  // Settled even if that failed: the room may have saved it, or its place must go back.
  if (await settleStart(deps, place)) return "open";
  return asked.status === "rejected" ? "failed" : "gone";
}

function reserve(
  deps: RegistryDeps,
  ownerId: PersonId,
  { pairing, wakes, sleeps }: Wanted,
): Promise<Outcome<NotReserved | "code-taken", Reserved> | InTheWay> {
  return changeRegistry(deps, ({ registry, starting, now }) => {
    const code = makeCode(deps.randomBytes(), ROOM_CODE_LENGTH);
    if (code === null) return refuse("code-taken"); // bytes that make no code also need new ones
    const paired = registry.findPlayer(ownerId, pairing);
    if (paired === null) return refuse("no-such-speaker");
    const { playerId } = paired;
    const found = registry.roomOn(paired);
    const shown = shownRoom(found, starting);
    if (shown?.isSleeping === false) {
      return { ok: true, place: shown.room, pairing, state: "published" };
    }
    if (!isSameSeen(shown?.room ?? null, wakes)) return refuse("stale-confirmation");
    const other = registry.roomOf(ownerId);
    const isOtherStarting = other !== null && starting.has(other.id);
    if (sleeps !== null && (isOtherStarting || !isSameSeen(other, sleeps))) {
      return refuse("stale-confirmation");
    }
    if (found?.isSleeping === false) {
      const state = shown === null ? "starting" : "waking";
      return { ok: true, place: found.room, pairing, state };
    }

    const room = { id: roomId(deps.newId()), code, ownerId, playerId, turn: 1 };
    const result = registry.startRoom(room, deps.players.isOnline(playerId), wakes);
    if (!result.ok) {
      const { reason } = result;
      if (reason !== "other-room-open") return refuse(reason);
      if (other === null) throw new Error("No room is in the way");
      return { ...refuse(reason), room: other, isStarting: isOtherStarting };
    }
    const { room: place } = result;
    starting.set(place.id, now + CLEANUP_RETRY_MS);
    return { ok: true, place, pairing, state: wakes === null ? "new" : "waking" };
  });
}
