import { makeCode } from "../domain/code.ts";
import { type PairingId, type PersonId, type RoomId, roomId } from "../domain/ids.ts";
import { CLEANUP_RETRY_MS, CODE_ATTEMPTS, ROOM_CODE_LENGTH } from "../domain/limits.ts";
import type { Profile } from "../domain/members.ts";
import type { OpenRoom, Seen } from "../domain/open-rooms.ts";
import { type Outcome, type Refused, refuse } from "../domain/outcome.ts";
import { changeRegistry } from "./change-registry.ts";
import { closeRoom } from "./close-room.ts";
import type { RegistryDeps } from "./messages.ts";
import { settleStart } from "./settle-start.ts";

/** `ends` is the room on another of their speakers that the owner agreed to end, if any. */
export type Wanted = { readonly pairing: PairingId; readonly ends: RoomId | null };

type Reserved = {
  readonly place: OpenRoom;
  readonly pairing: PairingId;
  readonly state: "new" | "starting" | "published";
};
type InTheWay = Refused<"other-room-open"> & {
  readonly room: Seen;
  readonly isStarting: boolean;
};
type NotReserved = "no-such-speaker" | "stale-confirmation" | "player-offline" | "service-full";
type NotStarted = NotReserved | "other-room-open" | "start-failed" | "start-failed-after-end";

/**
 * Answers the room on the owner's chosen speaker, starting one if there is none. Another speaker's
 * room ends first, but only the one that `ends` names, and only while the chosen speaker is online.
 * Rejects if it is not known how that went. The adapter has verified the owner.
 */
export async function startRoom(
  deps: RegistryDeps,
  owner: Profile,
  wanted: Wanted,
): Promise<Outcome<NotStarted, { readonly room: RoomId }>> {
  let hasEnded = false;
  const failed = () => refuse(hasEnded ? "start-failed-after-end" : "start-failed");
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const reserved = await reserve(deps, owner.id, wanted.pairing);
    if (!reserved.ok) {
      if (reserved.reason === "code-taken") continue;
      if (reserved.reason !== "other-room-open") {
        return hasEnded ? failed() : refuse(reserved.reason);
      }
      const other = await makeWay(deps, reserved, wanted.ends);
      if (other === "stays") return refuse("other-room-open");
      if (other === "ended") hasEnded = true;
      continue;
    }
    try {
      const result = await open(deps, owner, reserved);
      if (result === "open") return { ok: true, room: reserved.place.id };
      if (result === "failed") return failed();
    } catch (error) {
      // Saved wake-ups finish the work, so the room may still open.
      if (hasEnded) throw error;
      return failed();
    }
  }
  return failed();
}

/** Ends the other room only if the owner agreed to that. One that is gone already is cleared away. */
async function makeWay(
  deps: RegistryDeps,
  { room, isStarting }: InTheWay,
  ends: RoomId | null,
): Promise<"stays" | "ended" | "look-again"> {
  if (isStarting) {
    await settleStart(deps, room);
    return "look-again";
  }
  if (room.id !== ends && (await deps.roomSteps.settle(room)) === "open") return "stays";
  await closeRoom(deps, room);
  return room.id === ends ? "ended" : "look-again";
}

/**
 * Only the attempt that reserved a room ID creates that room, so an ID that was ever published
 * cannot be created again, however late a call arrives. "gone" means that the room ended or that
 * another attempt settled it, so the owner may begin again.
 */
async function open(
  deps: RegistryDeps,
  owner: Profile,
  reserved: Reserved,
): Promise<"open" | "gone" | "failed"> {
  const { place, pairing, state } = reserved;
  if (state === "published") {
    if ((await deps.roomSteps.settle(place)) === "open") return "open";
    await closeRoom(deps, place);
    return "gone";
  }
  if (state === "starting") return (await settleStart(deps, place)) ? "open" : "gone";
  const [created] = await Promise.allSettled([deps.roomSteps.create({ place, owner, pairing })]);
  // Settled even if creating failed: the room may have been stored, or its place must go back.
  if (await settleStart(deps, place)) return "open";
  return created.status === "rejected" ? "failed" : "gone";
}

function reserve(
  deps: RegistryDeps,
  ownerId: PersonId,
  pairing: PairingId,
): Promise<Outcome<NotReserved | "code-taken", Reserved> | InTheWay> {
  return changeRegistry(deps, ({ registry, starting, now }) => {
    const code = makeCode(deps.randomBytes(), ROOM_CODE_LENGTH);
    if (code === null) return refuse("code-taken"); // bytes that make no code also need new ones
    const playerId = registry.findPlayer(ownerId, pairing)?.playerId;
    if (playerId === undefined) return refuse("no-such-speaker");
    const room = { id: roomId(deps.newId()), code, ownerId, playerId, turn: 1 };
    const result = registry.startRoom(room, deps.players.isOnline(playerId), null);
    if (!result.ok) {
      const { reason } = result;
      if (reason !== "other-room-open") return refuse(reason);
      const other = registry.roomOf(ownerId);
      if (other === null) throw new Error("No room is in the way");
      return { ...refuse(reason), room: other, isStarting: starting.has(other.id) };
    }
    const { room: place, isNew } = result;
    if (isNew) starting.set(place.id, now + CLEANUP_RETRY_MS);
    const existing = starting.has(place.id) ? "starting" : "published";
    return { ok: true, place, pairing, state: isNew ? "new" : existing };
  });
}
