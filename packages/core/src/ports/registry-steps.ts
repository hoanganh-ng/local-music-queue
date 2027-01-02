import type { RoomId } from "../domain/ids.ts";
import type { Seen } from "../domain/open-rooms.ts";

/** What a room may ask of the Registry. Safe to repeat. */
export type RegistrySteps = {
  releasePlace(id: RoomId): Promise<void>;
  /** False if the Registry does not know the room. */
  sleepPlace(asleep: Seen): Promise<boolean>;
};
