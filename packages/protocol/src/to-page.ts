import * as v from "valibot";
import {
  foundVideos,
  id,
  nonnegativeInteger,
  roomEnded,
  seconds,
  sequence,
  songFields,
  volume,
} from "./fields.ts";
import { LogLine } from "./log-line.ts";

const action = v.picklist([
  "search",
  "add-song",
  "remove-any-song",
  "skip-directly",
  "vote",
  "move-song",
  "control-playback",
  "switch-auto-queue",
  "end-room",
]);

const songViewFields = {
  entry: id,
  song: v.object(songFields),
  addedBy: v.nullable(v.pipe(v.string(), v.maxLength(100))),
  isMine: v.boolean(),
  canRemove: v.boolean(),
};

/** Missing for a moment after a deploy, while the room still runs the version before turns. */
const turn = v.optional(sequence, 1);
const role = v.picklist(["owner", "guest"]);

const roomView = v.object({
  turn,
  code: id,
  // Missing for a moment after a deploy, while the room still runs the version before names.
  name: v.optional(v.nullable(v.string())),
  speaker: v.optional(v.nullable(id)),
  role,
  actions: v.pipe(v.array(action), v.readonly()),
  voteBlocked: v.nullable(v.picklist(["too-few-guests", "already-kept"])),
  current: v.nullable(
    v.object({
      ...songViewFields,
      play: id,
      isStarting: v.boolean(),
      positionSeconds: seconds,
      measuredAt: nonnegativeInteger,
    }),
  ),
  waiting: v.pipe(v.array(v.object(songViewFields)), v.readonly()),
  vote: v.nullable(
    v.object({
      closesAt: nonnegativeInteger,
      totals: v.object({ skip: nonnegativeInteger, keep: nonnegativeInteger }),
      mine: v.nullable(v.picklist(["skip", "keep"])),
      skipsNeeded: nonnegativeInteger,
    }),
  ),
  kept: v.nullable(v.object({ skip: nonnegativeInteger, keep: nonnegativeInteger })),
  pausedBecause: v.nullable(v.picklist(["owner", "failures"])),
  volume,
  isAutoQueueOn: v.boolean(),
  afterQueue: v.picklist(["similar-songs", "needs-a-song", "nothing-found", "resting", "stops"]),
  isSpeakerOnline: v.boolean(),
  endsAt: v.nullable(nonnegativeInteger),
  ownWaiting: v.object({ count: nonnegativeInteger, limit: nonnegativeInteger }),
});

const sleepingView = v.object({
  code: id,
  name: v.nullable(v.string()),
  speaker: v.nullable(id),
  role,
  owner: v.pipe(v.string(), v.maxLength(100)),
  turn: sequence,
  songs: nonnegativeInteger,
  keptUntil: nonnegativeInteger,
});

export const ToPage = v.variant("type", [
  v.object({
    type: v.literal("welcome"),
    who: id,
    expiresAt: nonnegativeInteger,
    now: nonnegativeInteger,
  }),
  v.object({ type: v.literal("room"), view: roomView }),
  v.object({ type: v.literal("sleeping"), view: sleepingView }),
  v.object({ type: v.literal("results"), lookup: id, videos: foundVideos }),
  v.object({
    type: v.literal("lookup-failed"),
    lookup: id,
    reason: v.picklist(["timed-out", "player-failed"]),
  }),
  v.object({ type: v.literal("answer"), command: id, refused: v.nullable(v.string()) }),
  v.object({
    type: v.literal("log"),
    lines: v.pipe(v.array(LogLine), v.readonly()),
  }),
  v.object({
    type: v.literal("activity"),
    before: v.nullable(sequence),
    lines: v.pipe(v.array(LogLine), v.maxLength(50), v.readonly()),
    hasOlder: v.boolean(),
  }),
  roomEnded,
]);

export type ToPage = v.InferOutput<typeof ToPage>;
