import { type Code, parseCode } from "@lmq/core/domain/code.ts";
import type { AttemptKey, PairingId, PersonId, PlayerId, RoomId } from "@lmq/core/domain/ids.ts";
import { PAIRING_CODE_LENGTH, ROOM_CODE_LENGTH } from "@lmq/core/domain/limits.ts";
import type { RegistryRecord } from "@lmq/core/ports/registry-store.ts";
import { arrayOf, isId, isNumber, isText, pairOf, shape } from "./saved-data.ts";

export function isRoomCode(value: unknown): value is Code {
  return isText(value) && parseCode(value, ROOM_CODE_LENGTH) === value;
}

function isPairingCode(value: unknown): value is Code {
  return isText(value) && parseCode(value, PAIRING_CODE_LENGTH) === value;
}

const attempts = shape({ failures: arrayOf(pairOf(isId<AttemptKey>, arrayOf(isNumber))) });

export const isRegistryRecord = shape<RegistryRecord>({
  registry: shape({
    pairings: shape({
      waiting: arrayOf(
        shape({ code: isPairingCode, playerId: isId<PlayerId>, expiresAt: isNumber }),
      ),
      paired: arrayOf(pairOf(isId<PersonId>, isId<PlayerId>)),
    }),
    openRooms: shape({
      rooms: arrayOf(shape({ id: isId<RoomId>, code: isRoomCode, ownerId: isId<PersonId> })),
    }),
    wrongPairingCodes: attempts,
    wrongRoomCodes: attempts,
  }),
  pairingIds: arrayOf(pairOf(isId<PersonId>, isId<PairingId>)),
  starting: arrayOf(pairOf(isId<RoomId>, isNumber)),
});
