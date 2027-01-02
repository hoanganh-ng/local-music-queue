import {
  evictDurableObject,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { roomId } from "@lmq/core/domain/ids.ts";
import { afterEach, expect, test } from "vitest";
import { newRoom, profile, registry, room, savedRegistry, savedRoom } from "./objects.ts";
import {
  api,
  closeSockets,
  connect,
  pairSpeaker,
  playerRequest,
  secret,
  speakers,
} from "./sockets.ts";

const owner = profile("test-owner");
const neighbour = profile("test-neighbour");
const PLAYER_ID = "66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925"; // of secret(0)
const playing = roomId("room-playing");

afterEach(async () => {
  await closeSockets();
  await reset();
});

/** The form that was live until 2027-01-02, written by hand so that it cannot change with the code. */
function onePlayerEach(more: object = {}) {
  return {
    registry: {
      pairings: {
        waiting: [{ code: "ABCDEFGH", playerId: "another-player", expiresAt: 4_000_000_000_000 }],
        paired: [
          [owner.id, PLAYER_ID],
          [neighbour.id, "their-player"],
        ],
      },
      openRooms: { rooms: [{ id: playing, code: "ABCDEF", ownerId: owner.id }] },
      wrongPairingCodes: { failures: [["key", [1]]] },
      wrongRoomCodes: { failures: [] },
    },
    pairingIds: [
      [neighbour.id, "their-pairing"],
      [owner.id, "my-pairing"],
    ],
    starting: [],
    ...more,
  };
}

async function save(record: object): Promise<void> {
  await runInDurableObject(registry(), (_object, { storage }) => {
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS registry (one INTEGER PRIMARY KEY CHECK (one = 1), record TEXT)",
    );
    storage.sql.exec(
      "INSERT OR REPLACE INTO registry (one, record) VALUES (1, ?)",
      JSON.stringify(record),
    );
  });
  await evictDurableObject(registry());
}

async function create(name: string): Promise<void> {
  const input = newRoom(name);
  await room(roomId(name)).create({
    ...input,
    owner,
    place: { ...input.place, ownerId: owner.id },
  });
}

test("a registry saved before names keeps its pairing and its open room", async () => {
  await create(playing);
  await save(onePlayerEach());

  const mine = { pairing: "my-pairing", name: null, isWaiting: false };
  const room = { id: playing, code: "ABCDEF", turn: 1 };
  expect(await speakers(owner)).toEqual([{ ...mine, room, sleeping: null }]);
  const player = await connect(secret(0));
  expect(await player.next()).toEqual({ type: "in-room", room: playing });

  const name = { pairing: "my-pairing", name: "IT" };
  expect((await api("/api/name-speaker", owner, name)).status).toBe(200);
  await evictDurableObject(registry());
  const { record } = await savedRegistry();
  expect(record).toEqual({
    registry: {
      ...onePlayerEach().registry,
      pairings: {
        waiting: onePlayerEach().registry.pairings.waiting,
        paired: [
          { pairing: "my-pairing", ownerId: owner.id, playerId: PLAYER_ID, name: "IT" },
          {
            pairing: "their-pairing",
            ownerId: neighbour.id,
            playerId: "their-player",
            name: null,
          },
        ],
      },
      openRooms: {
        rooms: [{ id: playing, code: "ABCDEF", ownerId: owner.id, playerId: PLAYER_ID, turn: 1 }],
        sleeping: [],
      },
    },
    starting: [],
  });
});

test.each(["finished by its wake-up alone", "given its place back"])(
  "a start saved before names is %s",
  async (how) => {
    const isCreated = how.startsWith("finished");
    if (isCreated) await create(playing);
    await save(onePlayerEach({ starting: [[playing, 1]] }));
    await runInDurableObject(registry(), (_object, { storage }) => storage.setAlarm(Date.now()));
    const { player: other } = await pairSpeaker(owner, secret(2));
    expect(await speakers(owner)).toMatchObject([{ room: null }, { room: null }]);

    await runDurableObjectAlarm(registry());

    expect((await savedRegistry()).record.starting).toEqual([]);
    expect(await speakers(owner)).toMatchObject([
      { pairing: "my-pairing", room: isCreated ? { id: playing } : null },
      { isWaiting: true, room: null },
    ]);
    expect((await savedRoom(playing)).record === null).toBe(!isCreated);
    expect(other.queued()).toEqual([]);
  },
);

test.each([
  ["a pairing without its ID", { pairingIds: [] }],
  ["neither form", { pairingIds: undefined }],
])("%s is refused and left as it is", async (_what, more) => {
  await save(onePlayerEach(more));
  expect((await api("/api/speakers", owner)).status).toBe(503);
  expect((await playerRequest(secret(0))).status).toBe(503);
  const stored = await runInDurableObject(registry(), (_object, { storage }) =>
    storage.sql.exec<{ record: string }>("SELECT record FROM registry").one(),
  );
  expect(stored.record).toBe(JSON.stringify(onePlayerEach(more)));
});
