import type { RoomId } from "../domain/ids.ts";

/** What a room may ask of the Registry. Safe to repeat. */
export type RegistrySteps = { releasePlace(id: RoomId): Promise<void> };
