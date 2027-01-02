import { type Code, parseCode } from "../../src/domain/code.ts";
import {
  attemptKey,
  type ConnectionId,
  commandId,
  connectionId,
  type EpochMs,
  type PairingId,
  type PersonId,
  type PlayerId,
  type PlayId,
  pairingId,
  personId,
  playerId,
  playId,
  type RoomId,
} from "../../src/domain/ids.ts";
import { LOG_ENTRIES_KEPT, PAIRING_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import type { Seen } from "../../src/domain/open-rooms.ts";
import type { PlaySnapshot } from "../../src/domain/play.ts";
import { Registry } from "../../src/domain/registry.ts";
import type { FoundVideo } from "../../src/domain/song.ts";
import type { Connection } from "../../src/ports/connections.ts";
import type { PlayerNotice } from "../../src/ports/players.ts";
import type { RegistryRecord, RegistryStore } from "../../src/ports/registry-store.ts";
import type { LogEntry, RoomRecord, RoomStore } from "../../src/ports/room-store.ts";
import { addSong } from "../../src/usecases/add-song.ts";
import { admit } from "../../src/usecases/admit.ts";
import { connectMember } from "../../src/usecases/connect-member.ts";
import { connectPlayer, type HeldPlay } from "../../src/usecases/connect-player.ts";
import { createRoom } from "../../src/usecases/create-room.ts";
import { endOwnRoom } from "../../src/usecases/end-own-room.ts";
import { joinRoom } from "../../src/usecases/join-room.ts";
import type {
  Deps,
  MemberRequest,
  PlayerSource,
  RoomMessage,
} from "../../src/usecases/messages.ts";
import { offerPairingCode } from "../../src/usecases/offer-pairing-code.ts";
import { pairPlayer } from "../../src/usecases/pair-player.ts";
import { receiveLookup } from "../../src/usecases/receive-lookup.ts";
import { releasePlace } from "../../src/usecases/release-place.ts";
import { renameRoom } from "../../src/usecases/rename-room.ts";
import type { RoomView } from "../../src/usecases/room-view.ts";
import { runPlayerReport } from "../../src/usecases/run-room-event.ts";
import { searchSongs } from "../../src/usecases/search-songs.ts";
import { settleTurn } from "../../src/usecases/settle-turn.ts";
import { sleepOwnRoom } from "../../src/usecases/sleep-own-room.ts";
import { sleepPlace } from "../../src/usecases/sleep-place.ts";
import { startRoom } from "../../src/usecases/start-room.ts";
import type { Confirmed } from "../../src/usecases/unpair-player.ts";
import { wakeRegistry } from "../../src/usecases/wake-registry.ts";
import { wakeRoom } from "../../src/usecases/wake-room.ts";
import { wakeSleepingRoom } from "../../src/usecases/wake-sleeping-room.ts";
import { aSong, roundTrip, T0 } from "../domain/builders.ts";

export const owner: Profile = { id: personId("sub-owner"), name: "Olga", picture: null };
export const ann: Profile = { id: personId("sub-ann"), name: "Ann", picture: null };
export const ben: Profile = { id: personId("sub-ben"), name: "Ben", picture: null };
export const speaker: PlayerId = playerId("speaker-1");
export const PLAYER: ConnectionId = connectionId("player-1");

export function video(name: string): FoundVideo {
  return { ...aSong(name), isLive: false };
}

export function typed(text: string): Code {
  const code = parseCode(text, text.length);
  if (code === null) throw new Error("Invalid fixture code");
  return code;
}

/** How a stopped process looks from inside, so that a real bug is not mistaken for it. */
class ProcessStopped extends Error {}

type SavedRoom = { record: RoomRecord; log: LogEntry[]; wakeAt: EpochMs | null };

export class World {
  now: EpochMs = T0;
  registry: RegistryRecord = {
    registry: Registry.empty().toSnapshot(),
    starting: [],
  };
  registryWakeAt: EpochMs | null = null;
  readonly rooms: Map<RoomId, SavedRoom> = new Map();
  readonly open: (Connection & { room: RoomId })[] = [];
  readonly dead: Set<ConnectionId> = new Set();
  readonly sent: { to: ConnectionId; message: RoomMessage }[] = [];
  /** Players connected to the Registry. */
  readonly online: Set<PlayerId> = new Set([speaker]);
  readonly notices: { player: PlayerId; notice: PlayerNotice }[] = [];
  readonly count = {
    roomReads: 0,
    roomWrites: 0,
    logReads: 0,
    registryReads: 0,
    registryWrites: 0,
  };
  failNext: "room.change" | "room.remove" | "registry.change" | null = null;
  isRegistryDown = false;
  /** Stores, sends and step crossings, including attempts refused by a stop. */
  steps = 0;
  /** Every step after this many rejects, like a stopped process. */
  stopAfter: number = Number.POSITIVE_INFINITY;
  readonly deps: Deps;
  #ids = 0;
  #draws = 0;

  constructor() {
    this.deps = this.#withSteps({
      rooms: this.#roomStore(),
      registry: this.#registryStore(),
      connections: { inRoom: (room) => this.open.filter((page) => page.room === room) },
      delivery: {
        send: async (to, message) => {
          this.#step();
          if (this.dead.has(to)) throw new Error(`Cannot reach ${to}`);
          this.sent.push({ to, message: roundTrip(message) });
        },
      },
      players: {
        isOnline: (player) => this.online.has(player),
        send: async (player, notice) => {
          this.#step();
          this.notices.push({ player, notice: roundTrip(notice) });
        },
      },
      now: () => this.now,
      newId: () => `id-${++this.#ids}`,
      randomBytes: () => distinctBytes(++this.#draws),
    });
  }

  with(changes: Partial<Deps>): Deps {
    return this.#withSteps(this.deps, changes);
  }

  #withSteps(base: Omit<Deps, "roomSteps" | "registrySteps">, changes: Partial<Deps> = {}): Deps {
    const deps: Deps = {
      ...base,
      ...changes,
      roomSteps: changes.roomSteps ?? {
        create: (room) => this.#cross(() => createRoom(deps, room)),
        sleep: (seen) => this.#cross(() => sleepOwnRoom(deps, seen)),
        settle: (open) => this.#cross(() => settleTurn(deps, open)),
        wake: (open, by) => this.#cross(() => wakeSleepingRoom(deps, open, by)),
        admit: (id, profile) => this.#cross(() => admit(deps, id, profile)),
        rename: (id, name) => this.#cross(() => renameRoom(deps, id, name)),
        end: (seen) => this.#cross(() => endOwnRoom(deps, seen)),
      },
      registrySteps: changes.registrySteps ?? {
        releasePlace: (id) => this.#cross(() => releasePlace(deps, id)),
        sleepPlace: (asleep) => this.#cross(() => sleepPlace(deps, asleep)),
      },
    };
    return deps;
  }

  async #cross<T>(run: () => Promise<T>): Promise<T> {
    this.#step();
    try {
      return await run();
    } finally {
      this.#step();
    }
  }

  #roomStore(): RoomStore {
    return {
      change: async (id, apply) => {
        this.count.roomReads++;
        const saved = this.rooms.get(id);
        const change = apply(saved === undefined ? null : roundTrip(saved.record));
        this.#failIfAsked("room.change");
        const isWakeUpMoved = saved !== undefined && saved.wakeAt !== change.wakeAt;
        if (change.save !== null || isWakeUpMoved) this.#step();
        if (change.save !== null) {
          this.count.roomWrites++;
          const log = [...(saved?.log ?? []), ...roundTrip(change.save.log)];
          this.rooms.set(id, {
            record: roundTrip(change.save.record),
            log: log.slice(-LOG_ENTRIES_KEPT),
            wakeAt: change.wakeAt,
          });
        } else if (saved !== undefined) {
          saved.wakeAt = change.wakeAt;
        }
        return change.reply;
      },
      remove: async (id) => {
        this.#failIfAsked("room.remove");
        this.#step();
        this.rooms.delete(id);
      },
      readLog: async (id, before, limit) => {
        this.count.logReads++;
        const log = this.rooms.get(id)?.log ?? [];
        const older = log.filter((entry) => before === null || entry.cursor < before);
        return roundTrip(older.reverse().slice(0, limit));
      },
    };
  }

  #registryStore(): RegistryStore {
    return {
      change: async (apply) => {
        if (this.isRegistryDown) throw new Error("Failed registry.change");
        this.count.registryReads++;
        const change = apply(roundTrip(this.registry));
        this.#failIfAsked("registry.change");
        if (change.save !== null || this.registryWakeAt !== change.wakeAt) this.#step();
        if (change.save !== null) {
          this.count.registryWrites++;
          this.registry = roundTrip(change.save);
        }
        this.registryWakeAt = change.wakeAt;
        return change.reply;
      },
    };
  }

  #failIfAsked(call: NonNullable<World["failNext"]>): void {
    if (this.failNext !== call) return;
    this.failNext = null;
    throw new Error(`Failed ${call}`);
  }

  #step(): void {
    this.steps++;
    if (this.steps > this.stopAfter) throw new ProcessStopped("The process has stopped");
  }

  /** The saved data, time and open pages only, for trying something without disturbing this one. */
  copy(): World {
    const copy = new World();
    copy.now = this.now;
    copy.registry = roundTrip(this.registry);
    copy.registryWakeAt = this.registryWakeAt;
    for (const [id, saved] of this.rooms) copy.rooms.set(id, roundTrip(saved));
    copy.open.push(...this.open);
    // Otherwise the copy would hand out IDs and codes that the saved data already holds.
    copy.#ids = this.#ids;
    copy.#draws = this.#draws;
    return copy;
  }

  /** Moves time on, waking the Registry and each room at their saved times, in order. */
  async advance(ms: number): Promise<void> {
    const until = this.now + ms;
    for (let next = this.#nextWakeUp(); next.at <= until; next = this.#nextWakeUp()) {
      this.now = Math.max(this.now, next.at);
      await next.wake();
    }
    this.now = until;
  }

  #nextWakeUp(): { at: EpochMs; wake: () => Promise<void> } {
    let next = {
      at: this.registryWakeAt ?? Number.POSITIVE_INFINITY,
      wake: () => wakeRegistry(this.deps),
    };
    for (const [id, { wakeAt }] of this.rooms) {
      if (wakeAt !== null && wakeAt < next.at) {
        next = { at: wakeAt, wake: () => wakeRoom(this.deps, id) };
      }
    }
    return next;
  }

  /** The pairing of this person's first player, or of the given one. Read without a use of a port. */
  pairing(by: Profile = owner, player?: PlayerId): PairingId {
    const { paired } = this.registry.registry.pairings;
    const found = paired.find(
      ({ ownerId, playerId }) => ownerId === by.id && (player ?? playerId) === playerId,
    );
    return found?.pairing ?? pairingId("none");
  }

  /** What Home would show in the question before unpairing, also for a room that is starting. */
  seen(by: Profile = owner, player?: PlayerId): Confirmed {
    const pairing = this.pairing(by, player);
    const { paired } = this.registry.registry.pairings;
    const on = paired.find((one) => one.pairing === pairing)?.playerId;
    const open = this.registry.registry.openRooms.rooms.find((room) => room.playerId === on);
    return { pairing, room: open === undefined ? null : { id: open.id, turn: open.turn } };
  }

  /** Starts a room on this person's first player. */
  start(by: Profile = owner, deps: Deps = this.deps): ReturnType<typeof startRoom> {
    return startRoom(deps, by, { pairing: this.pairing(by), wakes: null, sleeps: null });
  }

  record(id: RoomId): RoomRecord {
    const saved = this.rooms.get(id);
    if (saved === undefined) throw new Error(`No room ${id}`);
    return roundTrip(saved.record);
  }

  to(connection: ConnectionId): RoomMessage[] {
    return this.sent.filter((sent) => sent.to === connection).map((sent) => sent.message);
  }

  playback(connection: ConnectionId): Extract<RoomMessage, { type: "playback" }>[] {
    return this.to(connection).filter((message) => message.type === "playback");
  }
}

export class Party {
  readonly world: World;
  readonly room: RoomId;
  #commands = 0;

  constructor(world: World, room: RoomId) {
    this.world = world;
    this.room = room;
  }

  /** Asks on what the page shows now, unless another turn is given. */
  from(
    person: PersonId,
    connection: ConnectionId = tabOf(person),
    turn: number = this.turn,
  ): MemberRequest {
    const command = commandId(`command-${++this.#commands}`);
    return { room: this.room, person, connection, command, turn };
  }

  get seen(): Seen {
    return { id: this.room, turn: this.turn };
  }

  get turn(): number {
    return this.world.rooms.get(this.room)?.record.turn ?? 1;
  }

  player(connection: ConnectionId = PLAYER): PlayerSource {
    return { room: this.room, pairing: this.world.record(this.room).pairing, connection };
  }

  connect(held: HeldPlay | null = null, connection: ConnectionId = PLAYER) {
    return connectPlayer(this.world.deps, { ...this.player(connection), turn: this.turn }, held);
  }

  async join(profile: Profile): Promise<void> {
    const { code } = this.world.record(this.room).room;
    const request = { code, attemptKey: attemptKey(`key-${profile.name}`), profile };
    const joined = await joinRoom(this.world.deps, request);
    if (!joined.ok) throw new Error(joined.reason);
    const opened = await this.openTab(profile);
    if (!opened.ok) throw new Error(opened.reason);
  }

  /** Searches, has the speaker answer with that one video, and adds it. */
  async add(person: PersonId, name: string): ReturnType<typeof addSong> {
    const ask = this.from(person);
    const asked = await searchSongs(this.world.deps, ask, name);
    if (!asked.ok) throw new Error(asked.reason);
    const reply = { lookup: ask.command, videos: [video(name)] };
    const player = this.world.record(this.room).player ?? PLAYER;
    const answered = await receiveLookup(this.world.deps, this.player(player), reply);
    if (!answered.ok) throw new Error(answered.reason);
    const pick = { lookup: ask.command, videoId: video(name).videoId };
    return addSong(this.world.deps, this.from(person), pick);
  }

  get current(): PlaySnapshot | null {
    return this.world.record(this.room).room.playback.current;
  }

  /** Titles of the songs waiting, next first. */
  get waiting(): string[] {
    const { entries } = this.world.record(this.room).room.playback.queue;
    return entries.map((entry) => entry.song.title);
  }

  /** Connects a page by itself, as after a lost connection. */
  openTab(
    profile: Profile,
    connection: ConnectionId = tabOf(profile.id),
  ): ReturnType<typeof connectMember> {
    this.world.open.push({ id: connection, person: profile.id, room: this.room });
    return connectMember(this.world.deps, { room: this.room, profile, isDeliberate: false });
  }
}

/** What a page that connected to an open room shows. */
export function openView(connected: Awaited<ReturnType<typeof connectMember>>): RoomView {
  if (!connected.ok) throw new Error(connected.reason);
  if (connected.shown.type !== "room") throw new Error("The room sleeps");
  return connected.shown.view;
}

/** The current play's ID, or one that no play has. */
export function cur(p: Party): PlayId {
  return p.current?.id ?? playId("none");
}

/** How many times the room's log says that a song started. */
export function startedCount(p: Party): number {
  const log = p.world.rooms.get(p.room)?.log ?? [];
  return log.filter((entry) => entry.event.type === "song-started").length;
}

/** Different for every draw, and always enough for a code. */
function distinctBytes(draw: number): Uint8Array {
  return Uint8Array.from(
    { length: PAIRING_CODE_LENGTH },
    (_, i) => Math.floor(draw / 31 ** i) % 31,
  );
}

export function tabOf(person: PersonId): ConnectionId {
  return connectionId(`tab-${person}`);
}

/** A world where the owner has paired a speaker that is online, by itself or as one more. */
export async function paired(
  world: World = new World(),
  player: PlayerId = speaker,
  by: Profile = owner,
): Promise<World> {
  world.online.add(player);
  const offer = await offerPairingCode(world.deps, player);
  if (!offer.ok) throw new Error(offer.reason);
  const claim = { by: by.id, code: offer.code, attemptKey: attemptKey(by.name) };
  const claimed = await pairPlayer(world.deps, claim);
  if (!claimed.ok) throw new Error(claimed.reason);
  return world;
}

export async function party(world: World = new World()): Promise<Party> {
  await paired(world);
  const started = await world.start();
  if (!started.ok) throw new Error(started.reason);
  const p = new Party(world, started.room);
  await p.join(owner);
  const connected = await p.connect();
  if (!connected.ok) throw new Error(connected.reason);
  return p;
}

/**
 * A stand-in player: it follows the highest command number it has seen and ignores the rest, leaves
 * a play it already holds running, and never restarts one it has finished or dropped.
 */
export function follow(commands: readonly Extract<RoomMessage, { type: "playback" }>[]): {
  started: PlayId[];
  playing: PlayId | null;
  isPaused: boolean;
  volume: number;
} {
  const started: PlayId[] = [];
  let playing: PlayId | null = null;
  let isPaused = false;
  let volume = 100;
  let highest = 0;
  for (const command of commands) {
    if (command.number <= highest) continue;
    highest = command.number;
    ({ isPaused, volume } = command);
    const wanted = command.play?.id ?? null;
    if (wanted === playing) continue;
    // A play it started before and no longer holds was finished or dropped.
    if (wanted === null || started.includes(wanted)) {
      playing = null;
    } else {
      playing = wanted;
      started.push(wanted);
    }
  }
  return { started, playing, isPaused, volume };
}

/** Whether the room still accepts this player, tried on a copy. */
export async function isAccepted(world: World, from: PlayerSource): Promise<boolean> {
  return (await runPlayerReport(world.copy().deps, from, () => {})).ok;
}

/**
 * Repeats setUp and act, stopping the process after 0, 1, 2... steps until a run is not stopped.
 * Every run is checked, with the process running again. Answers how many runs were stopped.
 */
export async function atEveryStop<S extends { readonly world: World }>(
  setUp: () => Promise<S>,
  act: (state: S) => Promise<unknown>,
  check: (state: S) => Promise<void>,
): Promise<number> {
  for (let stop = 0; ; stop++) {
    const state = await setUp();
    const { world } = state;
    world.steps = 0;
    world.stopAfter = stop;
    const [result] = await Promise.allSettled([act(state)]);
    const isStopped = world.steps > stop;
    world.stopAfter = Number.POSITIVE_INFINITY;
    if (result.status === "rejected" && !(result.reason instanceof ProcessStopped)) {
      throw result.reason;
    }
    await check(state);
    if (!isStopped) return stop;
  }
}
