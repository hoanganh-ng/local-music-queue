import type { PairingId, RoomId } from "../domain/ids.ts";
import type { Profile } from "../domain/members.ts";
import type { OpenRoom } from "../domain/open-rooms.ts";

export type NewRoom = {
  readonly place: OpenRoom;
  readonly owner: Profile;
  readonly pairing: PairingId;
};

/** What the Registry may ask of a room. Each call is one step inside that room. */
export type RoomSteps = {
  /**
   * Rejects while the room has a record. A deleted room remembers nothing, so the Registry must ask
   * for each ID only once.
   */
  create(room: NewRoom): Promise<void>;
  /** Passes time first, so an expired room ends. */
  isLive(id: RoomId): Promise<boolean>;
  /** False if the room has ended or never existed. */
  letIn(id: RoomId, profile: Profile): Promise<boolean>;
  /** "closed" only once its place is released and its record deleted. */
  close(id: RoomId): Promise<"closed" | "missing">;
};
