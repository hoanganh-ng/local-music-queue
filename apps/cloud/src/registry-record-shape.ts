import { type Code, parseCode } from "@lmq/core/domain/code.ts";
import type { AttemptKey, PairingId, PersonId, PlayerId, RoomId } from "@lmq/core/domain/ids.ts";
import { PAIRING_CODE_LENGTH, ROOM_CODE_LENGTH } from "@lmq/core/domain/limits.ts";
import type { OpenRoom } from "@lmq/core/domain/open-rooms.ts";
import type { Paired } from "@lmq/core/domain/pairings.ts";
import type { PlayerName } from "@lmq/core/domain/player-name.ts";
import type { RegistryRecord } from "@lmq/core/ports/registry-store.ts";
import {
  arrayOf,
  either,
  isId,
  isNumber,
  isText,
  nullable,
  optional,
  pairOf,
  readSaved,
  shape,
} from "./saved-data.ts";

export function isRoomCode(value: unknown): value is Code {
  return isText(value) && parseCode(value, ROOM_CODE_LENGTH) === value;
}

function isPairingCode(value: unknown): value is Code {
  return isText(value) && parseCode(value, PAIRING_CODE_LENGTH) === value;
}

const attempts = shape({ failures: arrayOf(pairOf(isId<AttemptKey>, arrayOf(isNumber))) });

const waiting = arrayOf(
  shape({ code: isPairingCode, playerId: isId<PlayerId>, expiresAt: isNumber }),
);
const starting = arrayOf(pairOf(isId<RoomId>, isNumber));
const placeFields = { id: isId<RoomId>, code: isRoomCode, ownerId: isId<PersonId> };
/** Saved without a turn until rooms could sleep. Such a room is open for the first time. */
type SavedPlace = Omit<OpenRoom, "turn"> & { readonly turn?: number | undefined };
const places = arrayOf(
  shape<SavedPlace>({ ...placeFields, playerId: isId<PlayerId>, turn: optional(isNumber) }),
);

const isPlayersRecord = shape({
  registry: shape({
    pairings: shape({
      waiting,
      paired: arrayOf(
        shape<Paired>({
          pairing: isId<PairingId>,
          ownerId: isId<PersonId>,
          playerId: isId<PlayerId>,
          // Only text: what counts as one character may change, and nobody may lose a speaker by it.
          name: nullable(isId<PlayerName>),
        }),
      ),
    }),
    openRooms: shape({ rooms: places, sleeping: optional(places) }),
    wrongPairingCodes: attempts,
    wrongRoomCodes: attempts,
  }),
  starting,
  telling: optional(starting),
});

/** As saved until 2027-01-02, when an owner had one player. */
const isOnePlayerRecord = shape({
  registry: shape({
    pairings: shape({ waiting, paired: arrayOf(pairOf(isId<PersonId>, isId<PlayerId>)) }),
    openRooms: shape({ rooms: arrayOf(shape(placeFields)) }),
    wrongPairingCodes: attempts,
    wrongRoomCodes: attempts,
  }),
  pairingIds: arrayOf(pairOf(isId<PersonId>, isId<PairingId>)),
  starting,
});

function withTurn({ turn = 1, ...place }: SavedPlace): OpenRoom {
  return { ...place, turn };
}

export function readRegistryRecord(text: unknown): RegistryRecord {
  const label = "registry record";
  const saved = readSaved(text, either(isPlayersRecord, isOnePlayerRecord), label);
  if (!("pairingIds" in saved)) {
    const { rooms, sleeping = [] } = saved.registry.openRooms;
    const openRooms = { rooms: rooms.map(withTurn), sleeping: sleeping.map(withTurn) };
    const { telling = [], ...record } = saved;
    return {
      ...record,
      registry: { ...saved.registry, openRooms },
      ...(telling.length === 0 ? {} : { telling }),
    };
  }

  const { registry, pairingIds, starting } = saved;
  const { waiting, paired } = registry.pairings;
  const playerOf = new Map(paired);
  const pairingOf = new Map(pairingIds);
  const known = <T>(value: T | undefined): T => {
    if (value === undefined) throw new Error(`Invalid saved ${label}`);
    return value;
  };
  return {
    registry: {
      ...registry,
      pairings: {
        waiting,
        paired: paired.map(([ownerId, playerId]) => {
          return { pairing: known(pairingOf.get(ownerId)), ownerId, playerId, name: null };
        }),
      },
      openRooms: {
        rooms: registry.openRooms.rooms.map((room) => {
          return withTurn({ ...room, playerId: known(playerOf.get(room.ownerId)) });
        }),
        sleeping: [],
      },
    },
    starting,
  };
}
