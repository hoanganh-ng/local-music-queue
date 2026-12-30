import { makeCode } from "../domain/code.ts";
import { type PairingId, type PersonId, type RoomId, roomId } from "../domain/ids.ts";
import { CLEANUP_RETRY_MS, CODE_ATTEMPTS, ROOM_CODE_LENGTH } from "../domain/limits.ts";
import type { Profile } from "../domain/members.ts";
import type { OpenRoom } from "../domain/open-rooms.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { Room } from "../domain/room.ts";
import type { RoomRecord } from "../ports/room-store.ts";
import { changeRegistry } from "./change-registry.ts";
import { closeRoom } from "./close-room.ts";
import type { Deps } from "./messages.ts";
import { RoomWork } from "./room-work.ts";
import { runRoomEvent } from "./run-room-event.ts";
import { settleStart } from "./settle-start.ts";

type Reserved = {
  readonly place: OpenRoom;
  readonly pairing: PairingId;
  readonly state: "new" | "starting" | "published";
};

/**
 * Answers the owner's room, starting one if there is none. The adapter has verified the owner.
 * Only the attempt that reserved a room ID creates that room, so an ID that was ever published
 * cannot be created again, however late a call arrives.
 */
export async function startRoom(
  deps: Deps,
  owner: Profile,
): Promise<
  Outcome<
    "no-player" | "player-offline" | "service-full" | "start-failed",
    { readonly room: RoomId }
  >
> {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const reserved = await reserve(deps, owner.id);
    if (!reserved.ok) {
      if (reserved.reason === "code-taken") continue;
      return refuse(reserved.reason);
    }
    const room = reserved.place.id;
    try {
      if (await isUsable(deps, owner, reserved)) return { ok: true, room };
    } catch {
      return refuse("start-failed"); // saved wake-ups finish the work
    }
  }
  return refuse("start-failed");
}

/** If not, this room is gone or another attempt settled it, so the owner may begin again. */
async function isUsable(deps: Deps, owner: Profile, reserved: Reserved): Promise<boolean> {
  const { id } = reserved.place;
  if (reserved.state === "published") {
    const live = await runRoomEvent(deps, id, () => ({ ok: true }));
    if (!live.ok) await closeRoom(deps, id);
    return live.ok;
  }
  if (reserved.state === "starting") return settleStart(deps, id);
  const [created] = await Promise.allSettled([createRoom(deps, owner, reserved)]);
  // Settled even if creating failed: the room may have been stored, or its place must go back.
  const isSettled = await settleStart(deps, id);
  if (!isSettled && created.status === "rejected") throw created.reason;
  return isSettled;
}

function reserve(
  deps: Deps,
  ownerId: PersonId,
): Promise<Outcome<"no-player" | "player-offline" | "service-full" | "code-taken", Reserved>> {
  return changeRegistry(deps, ({ registry, pairingIds, starting, now }) => {
    const code = makeCode(deps.randomBytes(), ROOM_CODE_LENGTH);
    if (code === null) return refuse("code-taken"); // bytes that make no code also need new ones
    const player = registry.playerOf(ownerId);
    const isOnline = player !== null && deps.players.isOnline(player);
    const result = registry.startRoom({ id: roomId(deps.newId()), code, ownerId }, isOnline);
    if (!result.ok) return result;
    const { room: place, isNew } = result;
    if (isNew) starting.set(place.id, now + CLEANUP_RETRY_MS);
    const pairing = pairingIds.get(ownerId);
    if (pairing === undefined) throw new Error("An owner with a room has no pairing ID");
    const existing = starting.has(place.id) ? "starting" : "published";
    return { ok: true, place, pairing, state: isNew ? "new" : existing };
  });
}

function createRoom(deps: Deps, owner: Profile, { place, pairing }: Reserved): Promise<void> {
  return deps.rooms.change(place.id, (saved) => {
    if (saved !== null) throw new Error("Room ID is already used");
    const now = deps.now();
    const work = new RoomWork(emptyRecord(Room.open({ ...place, now }), pairing), now, deps.newId);
    work.log(work.room.arrive(owner, now));
    // Here only once a page connects. The speaker's absence is no loss, so it is not logged.
    work.room.leave(owner.id, now);
    work.room.playerLost(now);
    const { record, log, wakeAt } = work.finish([]);
    return { save: { record, log }, wakeAt, reply: undefined };
  });
}

function emptyRecord(room: Room, pairing: PairingId): RoomRecord {
  return {
    room: room.toSnapshot(),
    pairing,
    player: null,
    hasHadPlayer: false,
    commandNumber: 0,
    lookupCount: 0,
    positionReport: 0,
    logCount: 0,
    lookups: [],
    results: [],
    askedAt: [],
    commands: [],
    isClosing: false,
  };
}
