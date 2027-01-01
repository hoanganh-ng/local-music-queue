import { expect, test } from "vitest";
import { type AfterQueue, afterQueue } from "../../src/domain/after-queue.ts";
import type { AutoQueueSnapshot } from "../../src/domain/auto-queue.ts";
import { entryId, personId, playId } from "../../src/domain/ids.ts";
import type { PlaySnapshot } from "../../src/domain/play.ts";
import type { PlaybackSnapshot } from "../../src/domain/playback.ts";
import type { QueueEntry } from "../../src/domain/queue.ts";
import { aSong, T0 } from "./builders.ts";

const ana = personId("ana");
const awake: AutoQueueSnapshot = { isEnabled: true, isResting: false, askedPick: null };

function entry(name: string, addedBy: QueueEntry["addedBy"] = ana): QueueEntry {
  return { id: entryId(name), song: aSong(name), addedBy };
}

function play(name: string, addedBy: QueueEntry["addedBy"], hasStarted: boolean): PlaySnapshot {
  return {
    id: playId(name),
    entry: entry(name, addedBy),
    startDeadline: hasStarted ? null : T0 + 60_000,
    hasStarted,
    isPaused: false,
    positionSeconds: 0,
    measuredAt: T0,
  };
}

function playback(parts: {
  waiting?: readonly QueueEntry[];
  current?: PlaySnapshot | null;
  seeds?: readonly string[];
  rejected?: readonly string[];
}): PlaybackSnapshot {
  return {
    queue: { entries: parts.waiting ?? [] },
    history: {
      recent: [],
      rejected: (parts.rejected ?? []).map((name) => aSong(name).videoId),
      seeds: (parts.seeds ?? []).map((name) => aSong(name).videoId),
      nextSeedIndex: 0,
    },
    current: parts.current ?? null,
    pausedBecause: null,
    failuresInARow: 0,
  };
}

const table: readonly (readonly [string, AutoQueueSnapshot, PlaybackSnapshot, AfterQueue])[] = [
  ["switched off", { ...awake, isEnabled: false }, playback({ seeds: ["one"] }), "stops"],
  ["resting", { ...awake, isResting: true }, playback({ seeds: ["one"] }), "resting"],
  [
    "a pick is asked for",
    { ...awake, askedPick: entryId("mix"), triedSeeds: [aSong("one").videoId] },
    playback({ seeds: ["one"] }),
    "similar-songs",
  ],
  ["a seed is not tried yet", awake, playback({ seeds: ["one"] }), "similar-songs"],
  [
    "a person's song is waiting and was never skipped or failed",
    awake,
    playback({ waiting: [entry("one")] }),
    "similar-songs",
  ],
  [
    "a person's song is playing but not started and was never skipped or failed",
    awake,
    playback({ current: play("one", ana, false) }),
    "similar-songs",
  ],
  ["no seed", awake, playback({}), "needs-a-song"],
  [
    "every seed was tried",
    { ...awake, triedSeeds: [aSong("one").videoId] },
    playback({ seeds: ["one"], current: play("one", ana, true) }),
    "nothing-found",
  ],
  [
    "a skipped song is waiting again",
    awake,
    playback({ waiting: [entry("one")], rejected: ["one"] }),
    "needs-a-song",
  ],
  [
    "a skipped song is starting again",
    awake,
    playback({ current: play("one", ana, false), rejected: ["one"] }),
    "needs-a-song",
  ],
  [
    "a skipped song has started again",
    awake,
    playback({ current: play("one", ana, true), rejected: ["one"] }),
    "needs-a-song",
  ],
  [
    "a song that was tried already is starting again",
    { ...awake, triedSeeds: [aSong("one").videoId] },
    playback({ seeds: ["one"], current: play("one", ana, false) }),
    "nothing-found",
  ],
  [
    "an auto song is playing without seeds",
    awake,
    playback({ current: play("auto", "auto", true) }),
    "needs-a-song",
  ],
];

test.each(table)("%s", (_, autoQueue, snapshot, expected) => {
  expect(afterQueue(autoQueue, snapshot)).toBe(expected);
});
