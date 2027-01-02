import type { PairingId, PersonId, RoomId } from "../domain/ids.ts";
import type { Profile } from "../domain/members.ts";
import type { OpenRoom, Seen } from "../domain/open-rooms.ts";
import type { PlayerName } from "../domain/player-name.ts";

export type NewRoom = {
  readonly place: OpenRoom;
  readonly owner: Profile;
  readonly pairing: PairingId;
};

/** What the Registry may ask of a room. Each call is one step inside it, and passes time first. */
export type RoomSteps = {
  /**
   * Rejects while the room has a record. A deleted room remembers nothing, so the Registry must ask
   * for each ID only once.
   */
  create(room: NewRoom): Promise<void>;
  /** "asleep" if this step did it, and only once the place is free. "stale" in another turn. */
  sleep(seen: Seen): Promise<"asleep" | "stale" | "gone">;
  /** Whether it is open in this turn. "asleep" means that it is not, and never will be. */
  settle(open: Seen): Promise<"open" | "asleep" | "gone">;
  /** Quiet if it is refused, because the Registry always settles afterwards. */
  wake(open: Seen, by: PersonId): Promise<void>;
  /** "sleeping" for someone new, whom a sleeping room does not let in. */
  admit(id: RoomId, profile: Profile): Promise<"in" | "sleeping" | "gone">;
  /** Quiet if the room is gone. */
  rename(id: RoomId, name: PlayerName | null): Promise<void>;
  /** "ended" only once its place is released and its record deleted. "stale" in another turn. */
  end(seen: Seen): Promise<"ended" | "stale" | "gone">;
};
