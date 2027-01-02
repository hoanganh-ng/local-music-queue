import type { PersonId } from "@lmq/core/domain/ids.ts";
import type { RoomEvent } from "@lmq/core/domain/room-event.ts";
import { isQueueEntry } from "./room-record-shape.ts";
import { type Check, isBoolean, isId, isNumber, isText, oneOf, shape } from "./saved-data.ts";

type Type = RoomEvent["type"];
// Core defines events with the same fields together, so look for the one whose types include T.
type Fields<T extends Type, E extends RoomEvent = RoomEvent> = E extends RoomEvent
  ? T extends E["type"]
    ? Omit<E, "type">
    : never
  : never;

const nothing = shape({});
const byPerson = shape({ by: isId<PersonId> });
const ofEntry = shape({ entry: isQueueEntry });
const ofEntryByPerson = shape({ entry: isQueueEntry, by: isId<PersonId> });

// One line for every type, so that the compiler asks for a check when core gains an event.
const fieldsOf: { readonly [T in Type]: Check<Fields<T>> } = {
  joined: shape({ person: isId<PersonId> }),
  "song-added": ofEntryByPerson,
  "song-removed": ofEntryByPerson,
  "song-moved": ofEntryByPerson,
  "auto-picked": ofEntry,
  "song-started": ofEntry,
  "song-skipped": shape({ entry: isQueueEntry, by: isId<PersonId | "vote"> }),
  "song-failed": shape({ entry: isQueueEntry, why: isText }),
  paused: byPerson,
  resumed: byPerson,
  "vote-opened": byPerson,
  "room-woke": byPerson,
  "vote-closed": shape({
    result: oneOf("skip", "keep"),
    totals: shape({ skip: isNumber, keep: isNumber }),
  }),
  "auto-queue-switched": shape({ enabled: isBoolean, by: isId<PersonId> }),
  "auto-queue-rested": nothing,
  "auto-queue-woke": nothing,
  "paused-after-failures": nothing,
  "player-lost": nothing,
  "player-returned": nothing,
};

const hasType = shape({ type: isText });

export function isRoomEvent(value: unknown): value is RoomEvent {
  if (!hasType(value) || !Object.hasOwn(fieldsOf, value.type)) return false;
  return fieldsOf[value.type as Type](value);
}
