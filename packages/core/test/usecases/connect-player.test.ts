import { expect, test } from "vitest";
import { connectionId, pairingId, playerId } from "../../src/domain/ids.ts";
import { CLEANUP_RETRY_MS } from "../../src/domain/limits.ts";
import { connectPlayer } from "../../src/usecases/connect-player.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { endRoom } from "../../src/usecases/end-room.ts";
import { roomView } from "../../src/usecases/room-view.ts";
import { routePlayer } from "../../src/usecases/route-player.ts";
import { runRoomEvent } from "../../src/usecases/run-room-event.ts";
import { HOUR, SECOND } from "../domain/builders.ts";
import { owner, type Party, PLAYER, paired, party, speaker, type World } from "./world.ts";

function logged(p: Party): string[] {
  return p.world.rooms.get(p.room)?.log.map((entry) => entry.event.type) ?? [];
}

/** Where routing should send the speaker while this room is open. */
function inRoom(w: World, p: Pick<Party, "room">) {
  return { room: p.room, pairing: w.record(p.room).pairing };
}

test("the first arrival is not a return, and gets the wanted state", async () => {
  const p = await party();
  expect(p.world.rooms.get(p.room)?.log.map((entry) => entry.event.type)).toEqual(["joined"]);
  expect(p.world.playback(PLAYER)).toEqual([
    { type: "playback", number: 1, play: null, isPaused: false, volume: 100 },
  ]);
  expect(p.world.record(p.room)).toMatchObject({
    player: PLAYER,
    hasHadPlayer: true,
    room: { playerLostAt: null },
  });
});
test("a late disconnect from an old connection changes nothing", async () => {
  const p = await party();
  const w = p.world;
  await p.connect(null, connectionId("player-2"));
  expect(await disconnectPlayer(w.deps, p.player())).toEqual({
    ok: false,
    reason: "not-the-player",
  });
  expect(w.record(p.room).player).toBe("player-2");
});
test("a new connection is sent the wanted state again and reports positions from the start", async () => {
  const p = await party();
  const w = p.world;
  await runRoomEvent(w.deps, p.room, ({ draft }) => {
    draft.positionReport = 7;
    return { ok: true };
  });
  const second = connectionId("player-2");
  expect(await p.connect(null, second)).toEqual({ ok: true });
  expect(w.record(p.room).positionReport).toBe(0);
  expect(w.playback(second)).toMatchObject([{ number: 2, play: null }]);
});
test("routes a speaker as unpaired, waiting, to its room, then waiting after the room ends", async () => {
  const w = await paired();
  expect(await routePlayer(w.deps, playerId("stranger"))).toBe("unpaired");
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
  const p = await party();
  expect(await routePlayer(p.world.deps, speaker)).toEqual(inRoom(p.world, p));
  await endRoom(p.world.deps, p.from(owner.id));
  expect(await routePlayer(p.world.deps, speaker)).toBe("wait");
});
test("a speaker waits while its room is still starting", async () => {
  const w = await paired();
  w.steps = 0;
  w.stopAfter = 3; // reserved and created, not yet published
  await w.start();
  w.stopAfter = Number.POSITIVE_INFINITY;
  expect(w.rooms.size).toBe(1);
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
});
test("a speaker waits while its room sleeps, also if the Registry still lists it as open", async () => {
  const p = await party();
  const w = p.world;
  w.now += 72 * HOUR;
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
  expect(w.record(p.room).turn).toBe(2);
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
});
test("a speaker is not sent to an expired room, which is cleaned up instead", async () => {
  const p = await party();
  const w = p.world;
  w.now += 720 * HOUR;
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
  expect(w.rooms.size).toBe(0);
  expect(w.registry.registry.openRooms.rooms).toEqual([]);
});
test("a speaker is told to wait when an ended room cannot be cleared away", async () => {
  const p = await party();
  const w = p.world;
  w.rooms.clear();
  expect(await routePlayer(w.deps, speaker)).toBe("wait");
});
test("a speaker is sent to the room the owner started while an ended one was cleared", async () => {
  const p = await party();
  const w = p.world;
  w.now += 720 * HOUR;
  const { registry } = w.deps;
  let next: string | null = null;
  // Between the cleanup and the second look: the first Registry call that finds the room gone.
  const change: typeof registry.change = async (apply) => {
    if (next === null && w.rooms.size === 0) {
      const started = await w.start();
      if (!started.ok) throw new Error(started.reason);
      next = started.room;
    }
    return registry.change(apply);
  };
  const route = await routePlayer(w.with({ registry: { change } }), speaker);
  expect(next).not.toBeNull();
  expect(next).not.toBe(p.room);
  expect(route).toMatchObject({ room: next });
});
test("a speaker that missed go-to-room finds its room by asking", async () => {
  const w = await paired();
  const send = () => Promise.reject(new Error("Cannot reach the speaker"));
  const started = await w.start(owner, { ...w.deps, players: { ...w.deps.players, send } });
  if (!started.ok) throw new Error(started.reason);
  expect(w.notices).toEqual([]);
  expect(await routePlayer(w.deps, speaker)).toEqual(inRoom(w, started));
});
test("refuses a speaker with another pairing", async () => {
  const p = await party();
  const w = p.world;
  const before = w.record(p.room);
  const other = { ...p.player(connectionId("player-2")), pairing: pairingId("other"), turn: 1 };
  const refused = { ok: false, reason: "not-the-player" };
  expect(await connectPlayer(w.deps, other, null)).toEqual(refused);
  expect(await disconnectPlayer(w.deps, { ...other, connection: PLAYER })).toEqual(refused);
  expect(w.record(p.room)).toEqual(before);
});
test("logs a loss and a return once each", async () => {
  const p = await party();
  const w = p.world;
  expect(await disconnectPlayer(w.deps, p.player())).toEqual({ ok: true });
  expect(w.record(p.room)).toMatchObject({ player: null, room: { playerLostAt: w.now } });
  await disconnectPlayer(w.deps, p.player());
  w.now += SECOND;
  await p.connect();
  await p.connect(null, connectionId("player-2"));
  expect(logged(p)).toEqual(["joined", "player-lost", "player-returned"]);
});
test("the view says when the room ends while the speaker is away, and forgets it on return", async () => {
  const p = await party();
  const w = p.world;
  const endsAt = () => roomView(w.record(p.room), owner.id, w.now).endsAt;
  expect(endsAt()).toBeNull();
  w.now += HOUR;
  await disconnectPlayer(w.deps, p.player());
  expect(endsAt()).toBe(w.now + 71 * HOUR); // 3 days after the last activity comes first
  await p.connect();
  expect(endsAt()).toBeNull();

  // A room whose speaker is missing from its first moment.
  const unreached = await paired();
  const started = await unreached.start();
  if (!started.ok) throw new Error(started.reason);
  const view = roomView(unreached.record(started.room), owner.id, unreached.now);
  expect(view.endsAt).toBe(unreached.now + 72 * HOUR);
});
test("a speaker coming and going reads nothing from the Registry", async () => {
  const p = await party();
  const { registryReads } = p.world.count;
  await disconnectPlayer(p.world.deps, p.player());
  await p.connect();
  await p.world.advance(CLEANUP_RETRY_MS);
  expect(p.world.count.registryReads).toBe(registryReads);
});
test("only the player of the open room is sent to it", async () => {
  const p = await party();
  const w = p.world;
  const second = playerId("speaker-2");
  await paired(w, second);
  expect(await routePlayer(w.deps, speaker)).toEqual(inRoom(w, p));
  expect(await routePlayer(w.deps, second)).toBe("wait");
});
