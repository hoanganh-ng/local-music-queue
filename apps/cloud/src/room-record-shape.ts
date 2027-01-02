import type { AutoQueueSnapshot } from "@lmq/core/domain/auto-queue.ts";
import type {
  CommandId,
  ConnectionId,
  EntryId,
  PairingId,
  PersonId,
  PlayId,
  RoomId,
} from "@lmq/core/domain/ids.ts";
import type { Member } from "@lmq/core/domain/members.ts";
import type { PlaySnapshot } from "@lmq/core/domain/play.ts";
import type { PlayerName } from "@lmq/core/domain/player-name.ts";
import type { QueueEntry } from "@lmq/core/domain/queue.ts";
import type { RoomSnapshot } from "@lmq/core/domain/room.ts";
import { type FoundVideo, parseVideoId, type Song, type VideoId } from "@lmq/core/domain/song.ts";
import type { VotingSnapshot } from "@lmq/core/domain/voting.ts";
import type { MixLookup, PersonLookup, ResultSet, RoomRecord } from "@lmq/core/ports/room-store.ts";
import { isRoomCode } from "./registry-record-shape.ts";
import {
  arrayOf,
  either,
  isBoolean,
  isId,
  isNumber,
  isText,
  nullable,
  oneOf,
  optional,
  pairOf,
  shape,
} from "./saved-data.ts";

function isVideoId(value: unknown): value is VideoId {
  return isText(value) && parseVideoId(value) === value;
}

const songFields = {
  videoId: isVideoId,
  title: isText,
  channel: isText,
  durationSeconds: nullable(isNumber),
};

export const isQueueEntry = shape<QueueEntry>({
  id: isId<EntryId>,
  song: shape<Song>(songFields),
  addedBy: isId<PersonId | "auto">,
});

const play = shape<PlaySnapshot>({
  id: isId<PlayId>,
  entry: isQueueEntry,
  startDeadline: nullable(isNumber),
  hasStarted: isBoolean,
  isPaused: isBoolean,
  positionSeconds: isNumber,
  measuredAt: isNumber,
  positionAtLoss: optional(isNumber),
});

const member = shape<Member>({
  id: isId<PersonId>,
  name: isText,
  picture: nullable(isText),
  role: oneOf("owner", "guest"),
  isHere: isBoolean,
  lastSeenAt: isNumber,
});

const roomSnapshot = shape<RoomSnapshot>({
  id: isId<RoomId>,
  code: isRoomCode,
  members: shape({ ownerId: isId<PersonId>, members: arrayOf(member) }),
  playback: shape({
    queue: shape({ entries: arrayOf(isQueueEntry) }),
    history: shape({
      recent: arrayOf(isVideoId),
      rejected: arrayOf(isVideoId),
      seeds: arrayOf(isVideoId),
      nextSeedIndex: isNumber,
    }),
    current: nullable(play),
    pausedBecause: nullable(oneOf("owner", "failures")),
    failuresInARow: isNumber,
  }),
  voting: shape<VotingSnapshot>({
    current: nullable(
      shape({
        playId: isId<PlayId>,
        closesAt: isNumber,
        guests: arrayOf(isId<PersonId>),
        choices: arrayOf(pairOf(isId<PersonId>, oneOf("skip", "keep"))),
      }),
    ),
    keptPlayId: nullable(isId<PlayId>),
    keptTotals: optional(nullable(shape({ skip: isNumber, keep: isNumber }))),
    openedAt: arrayOf(pairOf(isId<PersonId>, isNumber)),
  }),
  volume: isNumber,
  autoQueue: shape<AutoQueueSnapshot>({
    isEnabled: isBoolean,
    isResting: isBoolean,
    askedPick: nullable(isId<EntryId>),
    triedSeeds: optional(arrayOf(isVideoId)),
  }),
  lastActivityAt: isNumber,
  playerLostAt: nullable(isNumber),
});

const personLookup = shape<PersonLookup>({
  kind: oneOf("person"),
  videoId: nullable(isVideoId),
  id: isId<CommandId>,
  person: isId<PersonId>,
  order: isNumber,
  due: isNumber,
});

const mixLookup = shape<MixLookup>({ kind: oneOf("mix"), id: isId<EntryId>, due: isNumber });

const resultSet = shape<ResultSet>({
  person: isId<PersonId>,
  lookup: isId<CommandId>,
  order: isNumber,
  keptUntil: isNumber,
  videos: arrayOf(shape<FoundVideo>({ ...songFields, isLive: isBoolean })),
});

export const isRoomRecord = shape<RoomRecord>({
  room: roomSnapshot,
  pairing: isId<PairingId>,
  name: optional(nullable(isId<PlayerName>)), // only text, as in the Registry
  player: nullable(isId<ConnectionId>),
  hasHadPlayer: isBoolean,
  commandNumber: isNumber,
  lookupCount: isNumber,
  positionReport: isNumber,
  logCount: isNumber,
  lookups: arrayOf(either(personLookup, mixLookup)),
  results: arrayOf(resultSet),
  askedAt: arrayOf(pairOf(isId<PersonId>, arrayOf(isNumber))),
  commands: arrayOf(isId<CommandId>),
  isClosing: isBoolean,
  turn: optional(isNumber),
  holdsPlace: optional(isBoolean),
});
