import { type ConnectionId, type EpochMs, entryId, type PersonId, playId } from "../domain/ids.ts";
import { CLEANUP_RETRY_MS, LOOKUP_TIMEOUT_MS } from "../domain/limits.ts";
import { isOpenTurn } from "../domain/open-rooms.ts";
import { Play } from "../domain/play.ts";
import { Room } from "../domain/room.ts";
import type { Events } from "../domain/room-event.ts";
import type { Connection } from "../ports/connections.ts";
import type { LogEntry, RoomRecord } from "../ports/room-store.ts";
import { toLogLine } from "./log-line.ts";
import type { RoomMessage } from "./messages.ts";
import { screenView, turnOf } from "./room-view.ts";
import { pageView } from "./sleeping-view.ts";

export type Outgoing = { readonly to: ConnectionId; readonly message: RoomMessage };

type Finished = {
  readonly record: RoomRecord;
  readonly log: readonly LogEntry[];
  readonly isChanged: boolean;
  readonly wakeAt: EpochMs;
  readonly outgoing: readonly Outgoing[];
};

type BesidesRoom = Omit<RoomRecord, "room">;

/** One event's working copy. Nothing leaves it before the save. */
export class RoomWork {
  readonly room: Room;
  readonly draft: { -readonly [K in keyof BesidesRoom]: BesidesRoom[K] };
  readonly now: EpochMs;
  readonly newId: () => string;
  readonly #loaded: RoomRecord;
  readonly #log: LogEntry[] = [];
  readonly #toPeople: { readonly person: PersonId; readonly message: RoomMessage }[] = [];
  readonly #toPlayer: Outgoing[] = [];
  readonly #viewsAsked = new Map<ConnectionId, PersonId>();
  #mustCommandPlayer = false;

  constructor(record: RoomRecord, now: EpochMs, newId: () => string) {
    const { room, ...draft } = record;
    this.room = Room.restore(room);
    this.draft = draft;
    this.now = now;
    this.newId = newId;
    this.#loaded = record;
  }

  get turn(): number {
    return turnOf(this.draft);
  }

  get isAsleep(): boolean {
    return !isOpenTurn(this.turn);
  }

  /** Nothing that is asked from now on reaches the old turn. Its place is freed after the save. */
  fallAsleep(): void {
    this.room.fallAsleep(this.now);
    this.draft.turn = this.turn + 1;
    this.draft.holdsPlace = true;
    this.draft.lookups = [];
    this.draft.results = [];
  }

  /** The player that is on its way is a new one, and its absence so far is no loss. */
  wakeUp(turn: number, by: PersonId): void {
    this.draft.turn = turn;
    this.draft.player = null;
    this.draft.holdsPlace = false;
    this.draft.hasHadPlayer = false;
    this.log(this.room.wakeUp(by, playId(this.newId()), this.now));
  }

  log(result: Events): void {
    for (const event of result.events) {
      this.draft.logCount++;
      this.#log.push({ cursor: this.draft.logCount, at: this.now, event });
    }
  }

  /**
   * Sends the message to every page the person has open, because the page that asked may have
   * reconnected under a new ID. Sends nothing if they have none.
   */
  tellPerson(person: PersonId, message: RoomMessage): void {
    this.#toPeople.push({ person, message });
  }

  /** Sends the person's view of the final record, even if it did not change. */
  tellView(to: ConnectionId, person: PersonId): void {
    this.#viewsAsked.set(to, person);
  }

  /**
   * Sends nothing if the speaker is offline. The message is dropped if this connection is no longer
   * current when the event finishes, so do not call this and then change draft.player.
   */
  tellPlayer(message: RoomMessage): void {
    const { player } = this.draft;
    if (player !== null) this.#toPlayer.push({ to: player, message });
  }

  /** Sends the wanted state even if it did not change. */
  commandPlayer(): void {
    this.#mustCommandPlayer = true;
  }

  /**
   * Applies every deadline that has passed. The room may be asleep or closing afterwards. Only the
   * shared path calls this (save-room-event.ts).
   */
  passTime(): void {
    if (!this.isAsleep) {
      const result = this.room.tick(this.now);
      this.log(result);
      if (result.isQuiet) this.fallAsleep();
    }
    if (this.isAsleep) {
      this.draft.isClosing = this.room.keptUntil <= this.now;
      return;
    }
    for (const lookup of this.draft.lookups) {
      if (lookup.kind === "person" && lookup.due <= this.now) {
        const { person, id } = lookup;
        this.tellPerson(person, { type: "lookup-failed", lookup: id, reason: "timed-out" });
      }
      // An overdue mix is a failed pick, unless auto queue is off or resting, or the speaker is away.
      if (lookup.kind === "mix" && lookup.due <= this.now) this.room.autoPickFailed(lookup.id);
    }
    this.draft.lookups = this.draft.lookups.filter((lookup) => lookup.due > this.now);
    this.draft.results = this.draft.results.filter((result) => result.keptUntil > this.now);
  }

  /**
   * Completes the event. Only the shared path calls this (save-room-event.ts), and create-room.ts to
   * create a record.
   */
  finish(pages: readonly Connection[]): Finished {
    if (!this.draft.isClosing && !this.isAsleep) {
      this.#forgetPickWithoutLookup();
      this.#startNextSong();
      this.#dropUnwantedMix();
      this.#askForMix();
      this.#addPlaybackCommand();
    }
    const record: RoomRecord = { room: this.room.toSnapshot(), ...this.draft };
    return {
      record,
      log: this.#log,
      isChanged: !isSame(record, this.#loaded),
      wakeAt: this.#wakeAt(),
      outgoing: record.isClosing ? roomEnded(record, pages) : this.#messages(record, pages),
    };
  }

  #messages(record: RoomRecord, pages: readonly Connection[]): Outgoing[] {
    if (!record.holdsPlace) {
      return [...this.#reachable(pages), ...this.#pageMessages(record, pages)];
    }
    // Everyone is told at every event until the place is free, because the process may have stopped
    // between saving the sleep and sending.
    const { player } = record;
    const ended = player === null ? [] : [{ to: player, message: ROOM_ENDED }];
    const sleeping = pages.flatMap(({ id, person }) =>
      person === "screen" || !isMember(record, person)
        ? []
        : [{ to: id, message: pageView(record, person, this.now) }],
    );
    return [...ended, ...sleeping];
  }

  #reachable(pages: readonly Connection[]): Outgoing[] {
    const { player } = this.draft;
    const toPages = this.#toPeople.flatMap(({ person, message }) =>
      pages.filter((page) => page.person === person).map(({ id }) => ({ to: id, message })),
    );
    return [...this.#toPlayer.filter(({ to }) => to === player), ...toPages];
  }

  /** The room decides whether a song is due. If none is, the new ID is stored nowhere. */
  #startNextSong(): void {
    this.room.startNext(playId(this.newId()), this.now);
  }

  /** A room saved before may name a pick with no lookup; forget it so the room can ask again. */
  #forgetPickWithoutLookup(): void {
    const { askedPick } = this.room.toSnapshot().autoQueue;
    const isLookedFor = this.draft.lookups.some(
      ({ kind, id }) => kind === "mix" && id === askedPick,
    );
    if (askedPick !== null && !isLookedFor) this.room.autoPickFailed(askedPick);
  }

  /** Only a mix the room asked for last can still be of use, even while the auto queue is off. */
  #dropUnwantedMix(): void {
    const { askedPick } = this.room.toSnapshot().autoQueue;
    this.draft.lookups = this.draft.lookups.filter(
      (lookup) => lookup.kind === "person" || lookup.id === askedPick,
    );
  }

  /** The room decides whether a pick is wanted. If none is, the new ID is stored nowhere. */
  #askForMix(): void {
    const id = entryId(this.newId());
    const seed = this.room.askAutoPick(id);
    if (seed === null) return;
    const due = this.now + LOOKUP_TIMEOUT_MS;
    this.draft.lookups = [...this.draft.lookups, { kind: "mix", id, due }];
    this.tellPlayer({ type: "find-mix", lookup: id, seed });
  }

  #addPlaybackCommand(): void {
    const { playback, volume } = this.room.toSnapshot();
    const { current } = playback;
    const isPaused = playback.pausedBecause !== null;
    const before = this.#loaded.room;
    const isDifferent =
      current?.id !== before.playback.current?.id ||
      isPaused !== (before.playback.pausedBecause !== null) ||
      volume !== before.volume;
    if (this.draft.player === null || !(isDifferent || this.#mustCommandPlayer)) return;
    const play = current && {
      id: current.id,
      videoId: current.entry.song.videoId,
      fromSeconds: Play.restore(current).positionSeconds(this.now),
    };
    this.draft.commandNumber++;
    const number = this.draft.commandNumber;
    this.tellPlayer({ type: "playback", number, play, isPaused, volume });
  }

  #wakeAt(): EpochMs {
    if (this.draft.isClosing || this.draft.holdsPlace) return this.now + CLEANUP_RETRY_MS;
    if (this.isAsleep) return this.room.keptUntil;
    return Math.min(this.room.nextWakeAt, ...this.draft.lookups.map((lookup) => lookup.due));
  }

  #pageMessages(record: RoomRecord, pages: readonly Connection[]): Outgoing[] {
    const views = new Map(this.#viewsAsked);
    const messages: Outgoing[] = [];
    for (const { id, person } of pages) {
      if (person === "screen") {
        const view = screenView(record);
        if (!isSame(view, screenView(this.#loaded))) {
          messages.push({ to: id, message: { type: "screen", view } });
        }
      } else if (this.#isViewChanged(record, person)) {
        views.set(id, person);
      }
    }
    for (const [to, person] of views) {
      messages.push({ to, message: pageView(record, person, this.now) });
    }
    return [...messages, ...this.#logMessages(record, pages)];
  }

  #isViewChanged(record: RoomRecord, person: PersonId): boolean {
    if (!isMember(record, person)) return false;
    if (!isMember(this.#loaded, person)) return true;
    return !isSame(pageView(record, person, this.now), pageView(this.#loaded, person, this.now));
  }

  #logMessages(record: RoomRecord, pages: readonly Connection[]): Outgoing[] {
    // A page that sees the room asleep reads what it missed once the room is awake.
    if (this.#log.length === 0 || this.isAsleep) return [];
    return pages.flatMap(({ id, person }) => {
      if (person === "screen" || !isMember(record, person)) return [];
      const lines = this.#log.map((entry) => toLogLine(entry, record.room.members, person));
      return [{ to: id, message: { type: "log" as const, lines } }];
    });
  }
}

const ROOM_ENDED = { type: "room-ended" } as const;

function roomEnded(record: RoomRecord, pages: readonly Connection[]): Outgoing[] {
  const everyone = pages.map((page) => page.id);
  if (record.player !== null) everyone.push(record.player);
  return everyone.map((to) => ({ to, message: ROOM_ENDED }));
}

function isMember(record: RoomRecord, person: PersonId): boolean {
  return record.room.members.members.some((member) => member.id === person);
}

/** Compares plain saved data. A different key order only costs one extra save or message. */
function isSame(a: object, b: object): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
