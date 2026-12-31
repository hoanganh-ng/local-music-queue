import {
  type EpochMs,
  type PersonId,
  type PlayerId,
  pairingId,
  type RoomId,
} from "../domain/ids.ts";
import { type Outcome, refuse } from "../domain/outcome.ts";
import { Registry } from "../domain/registry.ts";
import { changeRegistry, type RegistryWork } from "./change-registry.ts";
import { closeRoom } from "./close-room.ts";
import type { RegistryDeps } from "./messages.ts";
import type { Confirmed } from "./read-pairing.ts";

/** What differs between the actions. Whatever it changes when it refuses is saved too. */
type Change<R extends string> = (
  registry: Registry,
  now: EpochMs,
) => Outcome<R, { readonly former: PlayerId | null }>;

/**
 * Takes the owner's player away in the one safe order: check, end the room, check again and change.
 * Stopped in between, the old pairing still holds and the owner asks again. Not for adapters.
 */
export async function changePairing<R extends string>(
  deps: RegistryDeps,
  by: PersonId,
  seen: Confirmed,
  change: Change<R>,
): Promise<Outcome<R | "stale-confirmation">> {
  const checked = await changeRegistry(
    deps,
    (work): Outcome<R | "stale-confirmation", { readonly open: RoomId | null }> => {
      if (!isCurrent(work, by, seen)) return refuse("stale-confirmation");
      // Tried on a copy, so that an accepted code is not used up before the room has ended.
      const trial = Registry.restore(work.registry.toSnapshot());
      const tried = change(trial, work.now);
      if (!tried.ok) {
        work.registry = trial; // it may have counted a wrong code
        return refuse(tried.reason);
      }
      return { ok: true, open: work.registry.roomOf(by)?.id ?? null };
    },
  );
  if (!checked.ok) return checked;
  if (checked.open !== null) await closeRoom(deps, checked.open);

  const changed = await changeRegistry(
    deps,
    (work): Outcome<R | "stale-confirmation", { readonly former: PlayerId | null }> => {
      // The change would also drop a room started meanwhile, so having none comes first.
      if (!isCurrent(work, by, { ...seen, room: null })) return refuse("stale-confirmation");
      const result = change(work.registry, work.now);
      if (!result.ok) return result;
      if (work.registry.playerOf(by) === null) work.pairingIds.delete(by);
      else work.pairingIds.set(by, pairingId(deps.newId()));
      return result;
    },
  );
  if (!changed.ok) return changed;
  if (changed.former !== null) {
    // A failure is ignored because the player also learns this when it reconnects.
    await deps.players.send(changed.former, { type: "get-pairing-code" }).catch(() => undefined);
  }
  return { ok: true };
}

/** Still the confirmed pairing, and no open room other than the confirmed one. */
function isCurrent(work: RegistryWork, by: PersonId, seen: Confirmed): boolean {
  const open = work.registry.roomOf(by);
  return work.pairingIds.get(by) === seen.pairing && (open === null || open.id === seen.room);
}
