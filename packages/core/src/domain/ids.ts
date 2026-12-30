declare const idBrand: unique symbol;
type BrandedId<Kind extends string> = string & { readonly [idBrand]: Kind };

export type PersonId = BrandedId<"PersonId">;
export type RoomId = BrandedId<"RoomId">;
export type PlayId = BrandedId<"PlayId">;
export type EntryId = BrandedId<"EntryId">;
export type PlayerId = BrandedId<"PlayerId">;
export type AttemptKey = BrandedId<"AttemptKey">;
export type ConnectionId = BrandedId<"ConnectionId">;
export type PairingId = BrandedId<"PairingId">;
export type CommandId = BrandedId<"CommandId">;
export type EpochMs = number;

export function personId(value: string): PersonId {
  return value as PersonId;
}

export function roomId(value: string): RoomId {
  return value as RoomId;
}

export function playId(value: string): PlayId {
  return value as PlayId;
}

export function entryId(value: string): EntryId {
  return value as EntryId;
}

export function playerId(value: string): PlayerId {
  return value as PlayerId;
}

export function attemptKey(value: string): AttemptKey {
  return value as AttemptKey;
}

export function connectionId(value: string): ConnectionId {
  return value as ConnectionId;
}

export function pairingId(value: string): PairingId {
  return value as PairingId;
}

export function commandId(value: string): CommandId {
  return value as CommandId;
}
