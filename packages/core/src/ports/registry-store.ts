import type { EpochMs, RoomId } from "../domain/ids.ts";
import type { RegistrySnapshot } from "../domain/registry.ts";

export type RegistryRecord = {
  readonly registry: RegistrySnapshot;
  // Reserved, not usable yet, and when to look again.
  readonly starting: readonly (readonly [RoomId, EpochMs])[];
  // Open, but its player may not have been told yet, and when to tell it again. Missing if empty.
  readonly telling?: readonly (readonly [RoomId, EpochMs])[];
};

export type RegistryChange<R> = {
  readonly save: RegistryRecord | null;
  readonly wakeAt: EpochMs | null;
  readonly reply: R;
};

/**
 * `change` runs one at a time. The record and wake-up are stored together or not at all; on failure
 * it rejects. `wakeAt` replaces the wake-up even when `save` is null.
 */
export type RegistryStore = {
  change<R>(apply: (record: RegistryRecord) => RegistryChange<R>): Promise<R>;
};
