// biome-ignore-all lint/style/noExcessiveLinesPerFile: one class, and every rule of a room that needs more than one of its parts.
import { mayAskAutoPick } from "./after-queue.ts";
import { AutoQueue, type AutoQueueSnapshot } from "./auto-queue.ts";
import type { Code } from "./code.ts";
import type { EntryId, EpochMs, PersonId, PlayId, RoomId } from "./ids.ts";
import { DEFAULT_VOLUME, ROOM_KEPT_MS } from "./limits.ts";
import { Members, type MembersSnapshot, type Profile, type Role } from "./members.ts";
import { type Outcome, refuse } from "./outcome.ts";
import type { PlaySnapshot } from "./play.ts";
import { chooseAutoPick } from "./play-history.ts";
import { Playback, type PlaybackSnapshot } from "./playback.ts";
import type { QueueEntry } from "./queue.ts";
import type { Events, RoomEvent } from "./room-event.ts";
import { nextRoomDeadline } from "./room-schedule.ts";
import type { Choice } from "./skip-vote.ts";
import type { FoundVideo, Song, VideoId } from "./song.ts";
import { Voting, type VotingSnapshot } from "./voting.ts";

export type RoomSnapshot = {
  readonly id: RoomId;
  readonly code: Code;
  readonly members: MembersSnapshot;
  readonly playback: PlaybackSnapshot;
  readonly voting: VotingSnapshot;
  readonly volume: number;
  readonly autoQueue: AutoQueueSnapshot;
  readonly lastActivityAt: EpochMs;
  readonly playerLostAt: EpochMs | null;
};

export class Room {
  readonly #id: RoomId;
  readonly #code: Code;
  readonly #members: Members;
  readonly #playback: Playback;
  readonly #voting: Voting;
  #volume: number;
  readonly #autoQueue: AutoQueue;
  #lastActivityAt: EpochMs;
  #playerLostAt: EpochMs | null;

  private constructor(s: RoomSnapshot) {
    this.#id = s.id;
    this.#code = s.code;
    this.#members = Members.restore(s.members);
    this.#playback = Playback.restore(s.playback);
    this.#voting = Voting.restore(s.voting);
    this.#volume = s.volume;
    this.#autoQueue = AutoQueue.restore(s.autoQueue);
    this.#lastActivityAt = s.lastActivityAt;
    this.#playerLostAt = s.playerLostAt;
  }

  static open(room: { id: RoomId; code: Code; ownerId: PersonId; now: EpochMs }): Room {
    return new Room({
      id: room.id,
      code: room.code,
      members: { ownerId: room.ownerId, members: [] },
      playback: Playback.empty().toSnapshot(),
      voting: Voting.empty().toSnapshot(),
      volume: DEFAULT_VOLUME,
      autoQueue: AutoQueue.initial().toSnapshot(),
      lastActivityAt: room.now,
      playerLostAt: null,
    });
  }

  static restore(s: RoomSnapshot): Room {
    return new Room(s);
  }

  toSnapshot(): RoomSnapshot {
    return {
      id: this.#id,
      code: this.#code,
      members: this.#members.toSnapshot(),
      playback: this.#playback.toSnapshot(),
      voting: this.#voting.toSnapshot(),
      volume: this.#volume,
      autoQueue: this.#autoQueue.toSnapshot(),
      lastActivityAt: this.#lastActivityAt,
      playerLostAt: this.#playerLostAt,
    };
  }

  roleOf(id: PersonId): Role | null {
    return this.#members.roleOf(id);
  }

  findWaiting(id: EntryId): QueueEntry | null {
    return this.#playback.queue.find(id);
  }

  get nextWakeAt(): EpochMs {
    return this.#nextDeadline().at;
  }

  tick(now: EpochMs): Events & { readonly isQuiet: boolean } {
    const events: RoomEvent[] = [];
    for (let due = this.#nextDeadline(); due.at <= now; due = this.#nextDeadline()) {
      switch (due.kind) {
        case "sleep":
          return { events, isQuiet: true };
        case "close-vote":
          events.push(...this.#settleVote(due.at));
          break;
        case "fail-start": {
          const play = this.#playback.current;
          if (play !== null)
            events.push(...this.reportFailed(play.id, "no answer from the player").events);
          break;
        }
        case "rest-auto-queue":
          this.#autoQueue.rest();
          this.#playback.queue.dropAutoPick();
          events.push({ type: "auto-queue-rested" });
          break;
      }
    }
    return { events, isQuiet: false };
  }

  #nextDeadline() {
    return nextRoomDeadline({
      lastActivityAt: this.#lastActivityAt,
      playerLostAt: this.#playerLostAt,
      voteClosesAt: this.#voting.current?.closesAt ?? null,
      startDeadline: this.#playback.current?.startDeadline ?? null,
      autoQueueAwake: this.#autoQueue.isAwake,
    });
  }

  /** A sleeping room is gone then. */
  get keptUntil(): EpochMs {
    return this.#lastActivityAt + ROOM_KEPT_MS;
  }

  fallAsleep(now: EpochMs): void {
    this.playerLost(now);
    this.#voting.cancel();
    this.#autoQueue.forget();
  }

  wakeUp(by: PersonId, play: PlayId, now: EpochMs): Events {
    this.#lastActivityAt = now;
    this.#playerLostAt = now;
    this.#autoQueue.wake();
    this.#playback.wakeUp(play, now);
    return { events: [{ type: "room-woke", by }] };
  }

  noteActivity(now: EpochMs): Events {
    this.#lastActivityAt = now;
    if (!this.#autoQueue.wake()) return { events: [] };
    return { events: [{ type: "auto-queue-woke" }] };
  }

  arrive(profile: Profile, now: EpochMs): Events {
    const { isFirstTime } = this.#members.arrive(profile, now);
    if (this.roleOf(profile.id) === "guest") this.#voting.current?.countGuest(profile.id, now);
    return { events: isFirstTime ? [{ type: "joined", person: profile.id }] : [] };
  }

  leave(id: PersonId, now: EpochMs): void {
    this.#members.leave(id, now);
  }

  addSong(add: {
    entryId: EntryId;
    song: Song;
    by: PersonId;
  }): Outcome<"limit-reached" | "already-waiting", Events> {
    const entry = { id: add.entryId, song: add.song, addedBy: add.by };
    const result = this.#playback.queue.add(entry);
    if (!result.ok) return result;
    this.#autoQueue.settle();
    return { ok: true, events: [{ type: "song-added", entry, by: add.by }] };
  }

  removeSong(id: EntryId, by: PersonId): Outcome<"not-waiting", Events> {
    const result = this.#playback.queue.remove(id);
    if (!result.ok) return result;
    const { entry } = result;
    if (entry.addedBy === "auto") this.#playback.history.recordRejected(entry.song.videoId);
    return { ok: true, events: [{ type: "song-removed", entry, by }] };
  }

  moveSong(
    id: EntryId,
    toIndex: number,
    by: PersonId,
  ): Outcome<"not-waiting" | "auto-pick", Events> {
    const entry = this.findWaiting(id);
    if (entry === null) return refuse("not-waiting");
    const result = this.#playback.queue.move(id, toIndex);
    return result.ok ? { ok: true, events: [{ type: "song-moved", entry, by }] } : result;
  }

  skip(id: PlayId, by: PersonId): Outcome<"nothing-playing" | "stale-play", Events> {
    const play = this.#playback.current;
    if (play === null) return refuse("nothing-playing");
    if (play.id !== id) return refuse("stale-play");
    return { ok: true, events: this.#skipPlay(id, by) };
  }

  pause(by: PersonId, now: EpochMs): Outcome<"already-paused", Events> {
    const result = this.#playback.pause(now);
    return result.ok ? { ok: true, events: [{ type: "paused", by }] } : result;
  }

  resume(by: PersonId, now: EpochMs): Outcome<"not-paused", Events> {
    const result = this.#playback.resume(now);
    return result.ok ? { ok: true, events: [{ type: "resumed", by }] } : result;
  }

  setVolume(percent: number): Outcome<"out-of-range"> {
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) return refuse("out-of-range");
    this.#volume = percent;
    return { ok: true };
  }

  switchAutoQueue(isEnabled: boolean, by: PersonId): Events {
    if (!this.#autoQueue.switch(isEnabled)) return { events: [] };
    if (!isEnabled) this.#playback.queue.dropAutoPick();
    return { events: [{ type: "auto-queue-switched", enabled: isEnabled, by }] };
  }

  openVote(
    id: PlayId,
    by: PersonId,
    now: EpochMs,
  ): Outcome<
    | "nothing-playing"
    | "stale-play"
    | "vote-running"
    | "already-kept"
    | "too-few-guests"
    | "opened-recently",
    Events
  > {
    const play = this.#playback.current;
    if (play === null) return refuse("nothing-playing");
    if (play.id !== id) return refuse("stale-play");
    const guests = this.#members.guestsSeen(now);
    const result = this.#voting.open({ playId: id, openedBy: by, guests, now });
    return result.ok ? { ok: true, events: [{ type: "vote-opened", by }] } : result;
  }

  castVote(
    id: PlayId,
    by: PersonId,
    choice: Choice,
    now: EpochMs,
  ): Outcome<"no-vote" | "stale-play" | "vote-closed", Events> {
    const vote = this.#voting.current;
    if (vote === null) return refuse("no-vote");
    if (vote.playId !== id) return refuse("stale-play");
    const result = vote.cast(by, choice, now);
    return result.ok ? { ok: true, events: this.#settleVote(now) } : result;
  }

  #settleVote(now: EpochMs): RoomEvent[] {
    const vote = this.#voting.settle(now);
    if (vote === null) return [];
    const events: RoomEvent[] = [{ type: "vote-closed", result: vote.result, totals: vote.totals }];
    if (vote.result === "skip") events.push(...this.#skipPlay(vote.playId, "vote"));
    return events;
  }

  #skipPlay(id: PlayId, by: PersonId | "vote"): RoomEvent[] {
    const result = this.#finishPlay(id, "skipped");
    return result.ok ? [{ type: "song-skipped", entry: result.entry, by }] : [];
  }

  startNext(id: PlayId, now: EpochMs): PlaySnapshot | null {
    if (this.#playerLostAt !== null) return null;
    return this.#playback.startNext(id, now)?.toSnapshot() ?? null;
  }

  reportStarted(id: PlayId, now: EpochMs): Events {
    const play = this.#playback.current;
    const firstStart = play !== null && !play.hasStarted;
    const result = this.#playback.confirmStarted(id, now);
    return { events: result.ok && firstStart ? [{ type: "song-started", entry: play.entry }] : [] };
  }

  reportEnded(id: PlayId): Events {
    this.#finishPlay(id, "ended");
    return { events: [] };
  }

  reportFailed(id: PlayId, why: string): Events {
    const result = this.#finishPlay(id, "failed");
    if (!result.ok) return { events: [] };
    const events: RoomEvent[] = [{ type: "song-failed", entry: result.entry, why }];
    if (result.pausedAfterFailures) events.push({ type: "paused-after-failures" });
    return { events };
  }

  #finishPlay(id: PlayId, how: "ended" | "skipped" | "failed") {
    const result = this.#playback.finish(id, how);
    if (result.ok) this.#voting.cancel();
    return result;
  }

  reportPosition(id: PlayId, seconds: number, now: EpochMs): void {
    const play = this.#playback.current;
    if (play?.id === id) play.correctPosition(seconds, now);
  }

  playerLost(now: EpochMs): Events {
    if (this.#playerLostAt !== null) return { events: [] };
    this.#playerLostAt = now;
    this.#playback.current?.rememberPositionAtLoss(now);
    return { events: [{ type: "player-lost" }] };
  }

  playerReturned(stillPlaying: PlayId | null, now: EpochMs): Events {
    const wasLost = this.#playerLostAt !== null;
    this.#playerLostAt = null;
    this.#playback.playerReturned(stillPlaying, now);
    // Also when nobody noticed the loss: an answer may have gone missing with the old connection.
    this.#autoQueue.forgetTried();
    return { events: wasLost ? [{ type: "player-returned" }] : [] };
  }

  get wantsAutoPick(): boolean {
    return mayAskAutoPick(
      this.#autoQueue.toSnapshot(),
      this.#playback.toSnapshot(),
      this.#playerLostAt,
    );
  }

  askAutoPick(id: EntryId): VideoId | null {
    if (!this.wantsAutoPick) return null;
    const seed = this.#playback.history.takeSeed(this.#autoQueue.triedSeeds);
    if (seed !== null) this.#autoQueue.ask(id, seed);
    return seed;
  }

  offerAutoPick(
    id: EntryId,
    candidates: readonly FoundVideo[],
  ): Outcome<"not-needed" | "nothing-suitable", Events> {
    const { queue, history, current } = this.#playback;
    if (!this.#autoQueue.accepts(id) || queue.entries.length !== 0) return refuse("not-needed");
    const song = chooseAutoPick(candidates, history, current?.entry.song.videoId ?? null);
    if (song === null) return refuse("nothing-suitable");
    const result = queue.offerAutoPick(id, song);
    if (!result.ok) return result;
    this.#autoQueue.settle();
    return { ok: true, events: [{ type: "auto-picked", entry: { id, song, addedBy: "auto" } }] };
  }

  autoPickFailed(id: EntryId): void {
    this.#autoQueue.failPick(id, this.#playerLostAt !== null);
  }
}
