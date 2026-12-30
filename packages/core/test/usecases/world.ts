import { type Code, parseCode } from "../../src/domain/code.ts";
import {
  attemptKey,
  type ConnectionId,
  commandId,
  connectionId,
  type EpochMs,
  type PersonId,
  type PlayerId,
  personId,
  playerId,
  type RoomId,
  roomId,
} from "../../src/domain/ids.ts";
import { LOG_ENTRIES_KEPT, PAIRING_CODE_LENGTH } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { Registry } from "../../src/domain/registry.ts";
import { Room } from "../../src/domain/room.ts";
import type { Connection } from "../../src/ports/connections.ts";
import type { RegistryRecord, RegistryStore } from "../../src/ports/registry-store.ts";
import type { LogEntry, RoomRecord, RoomStore } from "../../src/ports/room-store.ts";
import type {
  Deps,
  MemberRequest,
  PlayerSource,
  RoomMessage,
} from "../../src/usecases/messages.ts";
import { offerPairingCode } from "../../src/usecases/offer-pairing-code.ts";
import { pairPlayer } from "../../src/usecases/pair-player.ts";
import { readPairing } from "../../src/usecases/read-pairing.ts";
import { runRoomEvent } from "../../src/usecases/run-room-event.ts";
import { roundTrip, T0 } from "../domain/builders.ts";

export const owner: Profile = { id: personId("sub-owner"), name: "Olga", picture: null };
export const ann: Profile = { id: personId("sub-ann"), name: "Ann", picture: null };
export const ben: Profile = { id: personId("sub-ben"), name: "Ben", picture: null };
export const speaker: PlayerId = playerId("speaker-1");
export const PLAYER: ConnectionId = connectionId("player-1");

export function typed(text: string): Code {
  const code = parseCode(text, text.length);
  if (code === null) throw new Error("Invalid fixture code");
  return code;
}

type SavedRoom = { record: RoomRecord; log: LogEntry[]; wakeAt: EpochMs | null };

export class World {
  now: EpochMs = T0;
  registry: RegistryRecord = {
    registry: Registry.empty().toSnapshot(),
    pairingIds: [],
    starting: [],
  };
  registryWakeAt: EpochMs | null = null;
  readonly rooms: Map<RoomId, SavedRoom> = new Map();
  readonly open: (Connection & { room: RoomId })[] = [];
  readonly dead: Set<ConnectionId> = new Set();
  readonly sent: { to: ConnectionId; message: RoomMessage }[] = [];
  readonly count = {
    roomReads: 0,
    roomWrites: 0,
    logReads: 0,
    registryReads: 0,
    registryWrites: 0,
  };
  failNext: "room.change" | "room.remove" | "registry.change" | null = null;
  readonly deps: Deps;
  #ids = 0;
  #draws = 0;

  constructor() {
    this.deps = {
      rooms: this.#roomStore(),
      registry: this.#registryStore(),
      connections: { inRoom: (room) => this.open.filter((page) => page.room === room) },
      delivery: {
        send: async (to, message) => {
          if (this.dead.has(to)) throw new Error(`Cannot reach ${to}`);
          this.sent.push({ to, message: roundTrip(message) });
        },
      },
      now: () => this.now,
      newId: () => `id-${++this.#ids}`,
      randomBytes: () => distinctBytes(++this.#draws),
    };
  }

  #roomStore(): RoomStore {
    return {
      change: async (id, apply) => {
        this.count.roomReads++;
        const saved = this.rooms.get(id);
        const change = apply(saved === undefined ? null : roundTrip(saved.record));
        this.#failIfAsked("room.change");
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
        this.count.registryReads++;
        const change = apply(roundTrip(this.registry));
        this.#failIfAsked("registry.change");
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

  from(person: PersonId, connection: ConnectionId = tabOf(person)): MemberRequest {
    const command = commandId(`command-${++this.#commands}`);
    return { room: this.room, person, connection, command };
  }

  player(connection: ConnectionId = PLAYER): PlayerSource {
    return { room: this.room, pairing: this.world.record(this.room).pairing, connection };
  }

  // Seed until Task 8.
  async join(profile: Profile): Promise<void> {
    await runRoomEvent(this.world.deps, this.room, (work) => {
      work.log(work.room.noteActivity(work.now));
      work.log(work.room.arrive(profile, work.now));
      return { ok: true };
    });
    this.world.open.push({ id: tabOf(profile.id), person: profile.id, room: this.room });
  }
}

/** Different for every draw, and always enough for a code. */
function distinctBytes(draw: number): Uint8Array {
  return Uint8Array.from(
    { length: PAIRING_CODE_LENGTH },
    (_, i) => Math.floor(draw / 31 ** i) % 31,
  );
}

function tabOf(person: PersonId): ConnectionId {
  return connectionId(`tab-${person}`);
}

/** A world where the owner has paired the speaker. */
export async function paired(world: World = new World()): Promise<World> {
  const offer = await offerPairingCode(world.deps, speaker);
  if (!offer.ok) throw new Error(offer.reason);
  const claim = { by: owner.id, code: offer.code, attemptKey: attemptKey("owner") };
  const claimed = await pairPlayer(world.deps, claim);
  if (!claimed.ok) throw new Error(claimed.reason);
  return world;
}

export async function party(world: World = new World()): Promise<Party> {
  await paired(world);
  const p = new Party(world, roomId("room-1"));
  await startRoom(world, p.room);
  await p.join(owner);
  await connectSpeaker(p);
  return p;
}

// Seed until Task 5.
async function startRoom(world: World, id: RoomId): Promise<void> {
  const confirmed = await readPairing(world.deps, owner.id);
  if (confirmed === null) throw new Error("The owner has no player");
  const room = Room.open({ id, code: typed("ABC234"), ownerId: owner.id, now: world.now });
  const record: RoomRecord = {
    room: room.toSnapshot(),
    pairing: confirmed.pairing,
    player: null,
    hasHadPlayer: false,
    commandNumber: 0,
    lookupCount: 0,
    positionReport: 0,
    logCount: 0,
    lookups: [],
    results: [],
    askedAt: [],
    commands: [],
    isClosing: false,
  };
  await world.deps.rooms.change(id, () => ({
    save: { record, log: [] },
    wakeAt: room.nextWakeAt,
    reply: null,
  }));
}

// Seed until Task 6.
async function connectSpeaker(p: Party): Promise<void> {
  await runRoomEvent(p.world.deps, p.room, (work) => {
    work.draft.player = PLAYER;
    work.draft.hasHadPlayer = true;
    work.room.playerReturned(null, work.now);
    work.commandPlayer();
    return { ok: true };
  });
}
