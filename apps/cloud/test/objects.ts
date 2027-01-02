import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { parseCode } from "@lmq/core/domain/code.ts";
import {
  attemptKey,
  type PairingId,
  pairingId,
  personId,
  playerId,
  type RoomId,
  roomId,
} from "@lmq/core/domain/ids.ts";
import type { Profile } from "@lmq/core/domain/members.ts";
import type { NewRoom } from "@lmq/core/ports/room-steps.ts";
import type { RegistryDeps, RoomDeps } from "@lmq/core/usecases/messages.ts";
import { offerPairingCode } from "@lmq/core/usecases/offer-pairing-code.ts";
import { pairPlayer } from "@lmq/core/usecases/pair-player.ts";
import { createRegistryStorage } from "../src/registry-storage.ts";
import { createRoomStorage } from "../src/room-storage.ts";

export function registry() {
  return env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
}

export function room(id: RoomId) {
  return env.ROOMS.get(env.ROOMS.idFromName(id));
}

export function profile(name: string): Profile {
  return { id: personId(name), name, picture: null };
}

export function newRoom(name: string): NewRoom {
  const owner = profile(name);
  const code = parseCode("ABCDEF", 6);
  if (code === null) throw new Error("Invalid fixture code");
  return {
    place: { id: roomId(name), code, ownerId: owner.id, playerId: playerId(name), turn: 1 },
    owner,
    pairing: pairingId(name),
  };
}

export function withRegistry<T>(run: (deps: RegistryDeps) => Promise<T>): Promise<T> {
  return runInDurableObject(registry(), (_object, { storage }) =>
    run({
      registry: createRegistryStorage(storage),
      // The waiting sockets are built in Task 5. These tests supply an online player.
      players: { isOnline: () => true, send: async () => {} },
      roomSteps: {
        create: (input) => room(input.place.id).create(input),
        sleep: (seen) => room(seen.id).sleep(seen),
        settle: (open) => room(open.id).settle(open),
        wake: (open, by) => room(open.id).wake(open, by),
        admit: (id, person) => room(id).admit(id, person),
        rename: (id, name) => room(id).rename(id, name),
        end: (seen) => room(seen.id).end(seen),
      },
      now: Date.now,
      newId: () => crypto.randomUUID(),
      randomBytes: () => crypto.getRandomValues(new Uint8Array(32)),
    }),
  );
}

export async function pair(deps: RegistryDeps, owner: Profile): Promise<PairingId> {
  const player = playerId(owner.id);
  const offer = await offerPairingCode(deps, player);
  if (!offer.ok) throw new Error(offer.reason);
  const claim = await pairPlayer(deps, {
    by: owner.id,
    code: offer.code,
    attemptKey: attemptKey(owner.id),
  });
  if (!claim.ok) throw new Error(claim.reason);
  return claim.pairing;
}

export async function savedRoom(id: RoomId) {
  return runInDurableObject(room(id), async (_object, { storage }) => {
    const rooms = createRoomStorage(storage);
    return {
      record: rooms.load(),
      log: await rooms.readLog(id, null, 500),
      alarm: await storage.getAlarm(),
    };
  });
}

export async function savedRegistry() {
  return runInDurableObject(registry(), async (_object, { storage }) => {
    const alarm = await storage.getAlarm();
    const record = await createRegistryStorage(storage).change((record) => ({
      save: null,
      wakeAt: alarm,
      reply: record,
    }));
    return { record, alarm };
  });
}

export async function pairingOf(by: Profile): Promise<string | null> {
  const { paired } = (await savedRegistry()).record.registry.pairings;
  return paired.find(({ ownerId }) => ownerId === by.id)?.pairing ?? null;
}

export function roomDeps(
  storage: DurableObjectStorage,
  send: RoomDeps["delivery"]["send"],
): RoomDeps {
  return {
    rooms: createRoomStorage(storage),
    connections: { inRoom: () => [] },
    delivery: { send },
    registrySteps: {
      releasePlace: (id) => registry().releasePlace(id),
      sleepPlace: (asleep) => registry().sleepPlace(asleep),
    },
    now: Date.now,
    newId: () => crypto.randomUUID(),
  };
}
