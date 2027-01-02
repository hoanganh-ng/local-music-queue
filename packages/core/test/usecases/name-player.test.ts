import { expect, test } from "vitest";
import { connectionId, pairingId, playerId, type RoomId } from "../../src/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "../../src/domain/limits.ts";
import { parsePlayerName } from "../../src/domain/player-name.ts";
import type { Deps } from "../../src/usecases/messages.ts";
import { namePlayer } from "../../src/usecases/name-player.ts";
import { readSpeakers } from "../../src/usecases/read-speakers.ts";
import { roomView } from "../../src/usecases/room-view.ts";
import { HOUR } from "../domain/builders.ts";
import { ann, atEveryStop, owner, PLAYER, paired, party, type World } from "./world.ts";

const annTab = connectionId(`tab-${ann.id}`);

const second = playerId("speaker-2");

function named(text: string) {
  const parsed = parsePlayerName(text);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.name;
}

test("a name stays with its player, and two players may have the same", async () => {
  const w = await paired(await paired(), second);
  for (const player of [undefined, second]) {
    const pairing = w.pairing(owner, player);
    expect(await namePlayer(w.deps, owner.id, pairing, named("IT"))).toEqual({ ok: true });
  }
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ name: "IT" }, { name: "IT" }]);
  await namePlayer(w.deps, owner.id, w.pairing(), null);
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ name: null }, { name: "IT" }]);
});
test("nobody names another person's player", async () => {
  const w = await paired();
  const { registryWrites } = w.count;
  const refused = { ok: false, reason: "no-such-speaker" };
  expect(await namePlayer(w.deps, ann.id, w.pairing(), named("Mine"))).toEqual(refused);
  expect(await namePlayer(w.deps, owner.id, pairingId("unknown"), named("IT"))).toEqual(refused);
  expect(w.count.registryWrites).toBe(registryWrites);
});

const give = (w: World, text: string, deps: Deps = w.deps) =>
  namePlayer(deps, owner.id, w.pairing(), named(text));
const nameIn = (w: World, room: RoomId) => w.record(room).name ?? null;

async function startedRoom(w: World, deps: Deps = w.deps): Promise<RoomId> {
  const started = await w.start(owner, deps);
  if (!started.ok) throw new Error(started.reason);
  return started.room;
}

test("a room starts with its speaker's name", async () => {
  const w = await paired();
  await give(w, "IT");
  expect(nameIn(w, await startedRoom(w))).toBe("IT");
});
test("a new name reaches everyone in the open room, and adds no line", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const lines = w.rooms.get(p.room)?.log.length;
  w.sent.length = 0;
  expect(await give(w, "IT")).toEqual({ ok: true });
  expect(w.to(annTab)).toMatchObject([{ type: "room", view: { name: "IT" } }]);
  expect(w.to(connectionId(`tab-${owner.id}`))).toMatchObject([{ view: { name: "IT" } }]);
  expect(w.to(PLAYER)).toEqual([]);
  expect(w.rooms.get(p.room)?.log).toHaveLength(lines ?? 0);
  await give(w, "");
  expect(w.to(annTab).at(-1)).toMatchObject({ view: { name: null } });
});
test("a name given while the room is being created is there when it opens", async () => {
  const w = await paired();
  await give(w, "Before");
  const { rooms } = w.deps;
  let isFirst = true;
  const slow = w.with({
    rooms: {
      ...rooms,
      change: async (id, apply) => {
        if (isFirst) {
          isFirst = false;
          expect(await give(w, "After")).toEqual({ ok: true });
          expect(w.rooms.size).toBe(0); // the creation is still held back
        }
        return rooms.change(id, apply);
      },
    },
  });
  expect(nameIn(w, await startedRoom(w, slow))).toBe("After");
});
test("two quick names, the first delivered last, leave the newer one in the room and the Registry", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const { roomSteps } = w.deps;
  let isFirst = true;
  const late = w.with({
    roomSteps: {
      ...roomSteps,
      rename: async (id, name) => {
        if (isFirst) {
          isFirst = false;
          await give(w, "Newer");
        }
        return roomSteps.rename(id, name);
      },
    },
  });
  await give(w, "Older", late);
  expect(nameIn(w, p.room)).toBe("Newer");
  expect(w.to(annTab).at(-1)).toMatchObject({ view: { name: "Newer" } });
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ name: "Newer" }]);
});
test("a name given while the room cannot be told is there after the next try", async () => {
  await atEveryStop(
    party,
    (p) => give(p.world, "IT"),
    async ({ world: w, room }) => {
      const [saved] = await readSpeakers(w.deps, owner.id);
      if (nameIn(w, room) === "IT") expect(saved?.name).toBe("IT");
      expect(await give(w, "IT")).toEqual({ ok: true }); // the same name again
      expect(nameIn(w, room)).toBe("IT");
    },
  );
});
test("a room is not opened before it knows its name", async () => {
  const w = await paired();
  await give(w, "IT");
  const { roomSteps } = w.deps;
  const rename = () => Promise.reject(new Error("The room is from before names"));
  const old = w.with({ roomSteps: { ...roomSteps, rename } });
  expect(await w.start(owner, old)).toEqual({ ok: false, reason: "start-failed" });
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ room: null }]);
  await w.advance(CLEANUP_RETRY_MS);
  const [room] = w.rooms.keys();
  expect(await readSpeakers(w.deps, owner.id)).toMatchObject([{ name: "IT", room: { id: room } }]);
  expect(w.rooms.values().next().value?.record.name).toBe("IT");
});
test("only the owner is told which speaker it is", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const view = (by: typeof owner) => roomView(w.record(p.room), by.id, w.now);
  expect(view(owner)).toMatchObject({ name: null, speaker: w.pairing() });
  expect(view(ann)).toMatchObject({ name: null, speaker: null });
});
test("a new name does not keep a quiet room awake", async () => {
  const p = await party();
  const w = p.world;
  await w.advance(71 * HOUR);
  await give(w, "IT");
  await w.advance(HOUR);
  expect(w.record(p.room).turn).toBe(2);
  await w.advance(27 * 24 * HOUR);
  expect(w.rooms.size).toBe(0);
  expect(await give(w, "Living room")).toEqual({ ok: true }); // and a room that is gone is no fault
});
