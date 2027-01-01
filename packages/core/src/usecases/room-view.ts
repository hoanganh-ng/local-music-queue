import type { Code } from "../domain/code.ts";
import type { EntryId, EpochMs, PersonId, PlayId } from "../domain/ids.ts";
import { MAX_WAITING_PER_PERSON, SONGS_NEXT_ON_SCREEN } from "../domain/limits.ts";
import type { MembersSnapshot, Role } from "../domain/members.ts";
import { type Action, actionsOf, mayRemove } from "../domain/permissions.ts";
import type { PlaySnapshot } from "../domain/play.ts";
import type { PauseReason } from "../domain/playback.ts";
import type { QueueEntry } from "../domain/queue.ts";
import { Room, type RoomSnapshot } from "../domain/room.ts";
import { type Choice, SkipVote, type VoteTotals } from "../domain/skip-vote.ts";
import type { Song } from "../domain/song.ts";
import { Voting } from "../domain/voting.ts";
import type { RoomRecord } from "../ports/room-store.ts";

export type SongView = {
  readonly entry: EntryId;
  readonly song: Song;
  readonly addedBy: string | null; // a display name; null if the app chose the song
  readonly isMine: boolean;
  readonly canRemove: boolean;
};

export type PlayView = SongView & {
  readonly play: PlayId;
  readonly isStarting: boolean; // the position stands still until the player confirms sound
  readonly positionSeconds: number;
  readonly measuredAt: EpochMs;
};

export type VoteView = {
  readonly closesAt: EpochMs;
  readonly totals: VoteTotals;
  readonly skipsNeeded: number;
};

export type RoomView = {
  readonly code: Code;
  readonly role: Role;
  readonly actions: readonly Action[]; // pages hold no rules
  readonly voteBlocked: "too-few-guests" | "already-kept" | null;
  readonly current: PlayView | null;
  readonly waiting: readonly SongView[];
  readonly vote: (VoteView & { readonly mine: Choice | null }) | null;
  readonly kept: VoteTotals | null;
  readonly pausedBecause: PauseReason | null;
  readonly volume: number;
  readonly isAutoQueueOn: boolean;
  readonly afterQueue: "similar-songs" | "needs-a-song" | "nothing-found" | "resting" | "stops";
  readonly isSpeakerOnline: boolean;
  readonly ownWaiting: { readonly count: number; readonly limit: number };
};

export type ScreenView = {
  readonly code: Code;
  readonly current: PlayView | null;
  readonly next: readonly SongView[];
  readonly vote: VoteView | null;
  readonly pausedBecause: PauseReason | null;
  readonly isSpeakerOnline: boolean;
};

export function roomView(record: RoomRecord, person: PersonId, now: EpochMs): RoomView {
  const { room } = record;
  const { code, members, playback, volume, autoQueue } = room;
  const role = members.members.find(({ id }) => id === person)?.role;
  if (role === undefined) throw new Error("Only members have a view of the room");
  const vote = runningVote(room);
  return {
    code,
    role,
    actions: actionsOf(role),
    voteBlocked: role === "guest" ? voteBlocked(room, person, now) : null,
    current: playback.current && playView(playback.current, members, person),
    waiting: playback.queue.entries.map((entry) => ({
      ...songView(entry, members, person),
      canRemove: mayRemove(role, person, entry),
    })),
    vote: vote && { ...voteView(vote), mine: vote.choiceOf(person) },
    kept: keptOf(room),
    pausedBecause: playback.pausedBecause,
    volume,
    isAutoQueueOn: autoQueue.isEnabled,
    afterQueue: afterQueueOf(record),
    isSpeakerOnline: record.player !== null,
    ownWaiting: {
      count: playback.queue.entries.filter((entry) => entry.addedBy === person).length,
      limit: MAX_WAITING_PER_PERSON,
    },
  };
}

export function screenView({ room, player }: RoomRecord): ScreenView {
  const { code, members, playback } = room;
  const vote = runningVote(room);
  return {
    code,
    current: playback.current && playView(playback.current, members, null),
    next: playback.queue.entries
      .slice(0, SONGS_NEXT_ON_SCREEN)
      .map((entry) => songView(entry, members, null)),
    vote: vote && voteView(vote),
    pausedBecause: playback.pausedBecause,
    isSpeakerOnline: player !== null,
  };
}

/** Members are never forgotten, so whoever did something in the room has a name. */
export function nameOf(members: MembersSnapshot, person: PersonId): string {
  const member = members.members.find(({ id }) => id === person);
  if (member === undefined) throw new Error("Only members appear in a room");
  return member.name;
}

/** The reader is null for the big screen, which belongs to nobody. */
function songView(entry: QueueEntry, members: MembersSnapshot, reader: PersonId | null): SongView {
  const { id, song, addedBy } = entry;
  return {
    entry: id,
    song,
    addedBy: addedBy === "auto" ? null : nameOf(members, addedBy),
    isMine: addedBy === reader,
    canRemove: false,
  };
}

function playView(play: PlaySnapshot, members: MembersSnapshot, reader: PersonId | null): PlayView {
  return {
    ...songView(play.entry, members, reader),
    play: play.id,
    isStarting: play.startDeadline !== null,
    positionSeconds: play.positionSeconds,
    measuredAt: play.measuredAt,
  };
}

function runningVote({ voting }: RoomSnapshot): SkipVote | null {
  return voting.current && SkipVote.restore(voting.current);
}

function voteView({ closesAt, totals, skipsNeeded }: SkipVote): VoteView {
  return { closesAt, totals, skipsNeeded };
}

function keptOf({ playback, voting }: RoomSnapshot): VoteTotals | null {
  const play = playback.current;
  return play === null ? null : Voting.restore(voting).keptTotals(play.id);
}

/** Pages hold no rules: the room says what comes after the queue. */
function afterQueueOf(record: RoomRecord): RoomView["afterQueue"] {
  const { autoQueue, playback } = record.room;
  if (!autoQueue.isEnabled) return "stops";
  if (autoQueue.isResting) return "resting";
  const failed = pickingFailed(record);
  if (hasPersonSong(playback) && !failed) return "similar-songs";
  if (playback.history.seeds.length === 0) return "needs-a-song";
  if (failed && !hasPersonWaiting(playback)) return "nothing-found";
  return "similar-songs";
}

/** Failed when every seed was tried, or an old record still names a pick with no lookup. */
function pickingFailed({ room, lookups }: RoomRecord): boolean {
  const asked = room.autoQueue.askedPick;
  if (asked !== null && lookups.some((lookup) => lookup.kind === "mix" && lookup.id === asked)) {
    return false;
  }
  // Rooms saved before tried seeds still keep the pick they asked for.
  if (asked !== null) return true;
  const tried = room.autoQueue.triedSeeds ?? [];
  const { seeds } = room.playback.history;
  return seeds.length > 0 && seeds.every((seed) => tried.includes(seed));
}

function hasPersonSong(playback: RoomSnapshot["playback"]): boolean {
  const current = playback.current;
  return (current !== null && current.entry.addedBy !== "auto") || hasPersonWaiting(playback);
}

function hasPersonWaiting({ queue, current }: RoomSnapshot["playback"]): boolean {
  if (queue.entries.some((entry) => entry.addedBy !== "auto")) return true;
  // A person's song that has not started is not a seed yet, so it still gets a turn.
  return current !== null && current.entry.addedBy !== "auto" && !current.hasStarted;
}

/**
 * What the room would answer this guest, tried on a copy. The wait between votes is left out,
 * because it passes without an event that would update the page.
 */
function voteBlocked(room: RoomSnapshot, guest: PersonId, now: EpochMs): RoomView["voteBlocked"] {
  const { current } = room.playback;
  if (current === null) return null;
  const answer = Room.restore(room).openVote(current.id, guest, now);
  if (answer.ok) return null;
  const { reason } = answer;
  return reason === "too-few-guests" || reason === "already-kept" ? reason : null;
}
