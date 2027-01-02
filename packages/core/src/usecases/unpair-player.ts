import type { PairingId, PersonId, PlayerId } from "../domain/ids.ts";
import { isSameSeen, type Seen } from "../domain/open-rooms.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { changeRegistry } from "./change-registry.ts";
import { closeRoom } from "./close-room.ts";
import type { RegistryDeps } from "./messages.ts";
import { settleStart } from "./settle-start.ts";

/** What the question showed and sends back, so that an old one cannot act on a newer state. */
export type Confirmed = { readonly pairing: PairingId; readonly room: Seen | null };

type Checked = { readonly room: Seen | null; readonly state: "settled" | "starting" | "waking" };

/**
 * Ends the room on this player, open or sleeping, and frees the player, in the one safe order: check, end
 * the room, check again and unpair. Stopped in between, the pairing still holds and the owner asks
 * again. The adapter has verified the person.
 */
export async function unpairPlayer(
  deps: RegistryDeps,
  by: PersonId,
  seen: Confirmed,
): Promise<Outcome<"stale-confirmation">> {
  let checked = await check(deps, by, seen.pairing);
  if (checked?.state === "starting" && checked.room !== null) {
    // Its owner was not told of this room yet, so it is opened or cleared away first.
    await settleStart(deps, checked.room);
    checked = await check(deps, by, seen.pairing);
  }
  if (checked === null || checked.state === "waking") return refuse("stale-confirmation");
  const { room } = checked;
  // None left is less than the person agreed to end.
  if (room !== null) {
    const isAgreed = isSameSeen(room, seen.room) && (await closeRoom(deps, room));
    if (!isAgreed) return refuse("stale-confirmation");
  }

  const former = await changeRegistry(deps, ({ registry }): PlayerId | null => {
    const paired = registry.findPlayer(by, seen.pairing);
    // Unpairing would also drop a room started meanwhile, so having none comes first.
    if (paired === null || registry.roomOn(paired) !== null) return null;
    return registry.unpair(by, seen.pairing)?.playerId ?? null;
  });
  if (former === null) return refuse("stale-confirmation");
  // A failure is ignored because the player also learns this when it reconnects.
  await deps.players.send(former, { type: "get-pairing-code" }).catch(() => undefined);
  return { ok: true };
}

function check(deps: RegistryDeps, by: PersonId, pairing: PairingId): Promise<Checked | null> {
  return changeRegistry(deps, ({ registry, starting }): Checked | null => {
    const paired = registry.findPlayer(by, pairing);
    if (paired === null) return null;
    const room = registry.roomOn(paired)?.room ?? null;
    if (room === null || !starting.has(room.id)) return { room, state: "settled" };
    return { room, state: room.turn === 1 ? "starting" : "waking" };
  });
}
