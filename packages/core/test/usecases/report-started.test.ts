import { expect, test } from "vitest";
import { connectionId } from "../../src/domain/ids.ts";
import {
  FAILURES_BEFORE_PAUSE,
  LOOKUP_TIMEOUT_MS,
  PLAYER_AWAY_MS,
  START_TIMEOUT_MS,
} from "../../src/domain/limits.ts";
import type { HeldPlay } from "../../src/usecases/connect-player.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import type { PlayerSource } from "../../src/usecases/messages.ts";
import { reportEnded } from "../../src/usecases/report-ended.ts";
import { reportFailed } from "../../src/usecases/report-failed.ts";
import { reportPosition } from "../../src/usecases/report-position.ts";
import { reportStarted } from "../../src/usecases/report-started.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { MINUTE, SECOND } from "../domain/builders.ts";
import { cur, owner, type Party, PLAYER, party, startedCount } from "./world.ts";

const PLAYER_2 = connectionId("player-2");

const logged = (p: Party) => p.world.rooms.get(p.room)?.log.map((entry) => entry.event) ?? [];
const loggedTypes = (p: Party) => logged(p).map((event) => event.type);

/** A party with these songs added, the first of them confirmed as started. */
async function playing(...names: string[]): Promise<Party> {
  const p = await party();
  for (const name of names) await p.add(owner.id, name);
  await reportStarted(p.world.deps, p.player(), cur(p));
  return p;
}

test("a song that started while the speaker was away plays on past the old deadline", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await disconnectPlayer(w.deps, p.player());
  w.now += 30 * SECOND;
  await p.connect({ play: id, state: "sounding", atSeconds: 29 }, connectionId("player-2"));
  await w.advance(2 * MINUTE);
  expect(cur(p)).toBe(id);
  expect(startedCount(p)).toBe(1);
});
test("what the owner changed meanwhile reaches the returning speaker", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await reportStarted(w.deps, p.player(), id);
  await disconnectPlayer(w.deps, p.player());
  await setVolume(w.deps, p.from(owner.id), 20);
  const back = connectionId("player-2");
  await p.connect({ play: id, state: "paused", atSeconds: 50 }, back);
  expect(w.playback(back)).toMatchObject([
    { play: { id, fromSeconds: 50 }, isPaused: false, volume: 20 },
  ]);
});
test("a speaker that restarted gets the same song from where it was", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await reportStarted(w.deps, p.player(), id);
  w.now += 20 * SECOND;
  await disconnectPlayer(w.deps, p.player());
  w.now += MINUTE;
  await p.connect(null, connectionId("player-2"));
  expect(w.playback(connectionId("player-2"))).toMatchObject([{ play: { id, fromSeconds: 20 } }]);
  await reportStarted(w.deps, p.player(connectionId("player-2")), id);
  expect(startedCount(p)).toBe(1);
});
test("a song loading again on return fails if it never sounds", async () => {
  for (const hadStarted of [false, true]) {
    const p = await party();
    const w = p.world;
    await p.add(owner.id, "one");
    const id = cur(p);
    if (hadStarted) await reportStarted(w.deps, p.player(), id);
    await disconnectPlayer(w.deps, p.player());
    await p.connect({ play: id, state: "loading" }, connectionId("player-2"));
    await w.advance(MINUTE - 1);
    expect(cur(p)).toBe(id);
    await w.advance(1);
    expect(p.current).toBeNull();
  }
});
test("a repeated or older position report does not turn the song back", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await reportStarted(w.deps, p.player(), id);
  const commands = w.playback(PLAYER);
  await reportPosition(w.deps, p.player(), { play: id, seconds: 10, number: 2 });
  const { measuredAt } = p.current ?? {};
  w.now += 10 * SECOND;
  await reportPosition(w.deps, p.player(), { play: id, seconds: 10, number: 2 });
  await reportPosition(w.deps, p.player(), { play: id, seconds: 5, number: 1 });
  expect(p.current).toMatchObject({ positionSeconds: 10, measuredAt });
  expect(w.playback(PLAYER)).toEqual(commands);
});
test("a song that ended while away is not played again", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await p.add(owner.id, "two");
  const id = cur(p);
  await disconnectPlayer(w.deps, p.player());
  await p.connect({ play: id, state: "ended" }, connectionId("player-2"));
  expect(p.current?.entry.song.title).toBe("two");
  expect(startedCount(p)).toBe(1);
});

/** Everything that a report which changes nothing must leave alone. */
function state(p: Party) {
  const { sent, count } = p.world;
  return structuredClone({ saved: p.world.rooms.get(p.room), sent, writes: count.roomWrites });
}

async function sendEveryReport(p: Party, from: PlayerSource, play = cur(p)) {
  const { deps } = p.world;
  return [
    await reportStarted(deps, from, play),
    await reportPosition(deps, from, { play, seconds: 99, number: 9 }),
    await reportEnded(deps, from, play),
    await reportFailed(deps, from, play, "late"),
  ];
}

test("reports for an earlier play change nothing", async () => {
  const p = await playing("one", "two", "three");
  const earlier = cur(p);
  await reportEnded(p.world.deps, p.player(), earlier);
  expect(p.current?.entry.song.title).toBe("two");
  p.world.now += SECOND;
  const before = state(p);
  const ok = { ok: true };
  expect(await sendEveryReport(p, p.player(), earlier)).toEqual([ok, ok, ok, ok]);
  expect(state(p)).toEqual(before);
});
test("a late position for an earlier play does not use up the current play's numbers", async () => {
  const p = await playing("one", "two");
  const { deps } = p.world;
  const earlier = cur(p);
  await reportEnded(deps, p.player(), earlier);
  await reportStarted(deps, p.player(), cur(p));
  await reportPosition(deps, p.player(), { play: earlier, seconds: 170, number: 9 });
  expect(p.world.record(p.room).positionReport).toBe(0);
  await reportPosition(deps, p.player(), { play: cur(p), seconds: 3, number: 1 });
  expect(p.current?.positionSeconds).toBe(3);
  expect(p.world.record(p.room).positionReport).toBe(1);
});
test("reports from an old connection change nothing", async () => {
  const p = await playing("one", "two");
  await p.connect({ play: cur(p), state: "sounding", atSeconds: 0 }, PLAYER_2);
  p.world.now += SECOND;
  const before = state(p);
  const refused = { ok: false, reason: "not-the-player" };
  expect(await sendEveryReport(p, p.player())).toEqual([refused, refused, refused, refused]);
  expect(state(p)).toEqual(before);
});
test("a new connection numbers its positions from the start again", async () => {
  const p = await playing("one");
  const { deps } = p.world;
  await reportPosition(deps, p.player(), { play: cur(p), seconds: 10, number: 7 });
  await p.connect({ play: cur(p), state: "sounding", atSeconds: 11 }, PLAYER_2);
  await reportPosition(deps, p.player(PLAYER_2), { play: cur(p), seconds: 12, number: 1 });
  expect(p.current?.positionSeconds).toBe(12);
});
test("no answer for 60 seconds fails the play and stops the speaker", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  w.sent.length = 0;
  await w.advance(START_TIMEOUT_MS - 1);
  expect(w.playback(PLAYER)).toEqual([]);
  await w.advance(1);
  expect(p.current).toBeNull();
  expect(loggedTypes(p).at(-1)).toBe("song-failed");
  expect(w.playback(PLAYER)).toMatchObject([{ play: null, isPaused: false }]);
});
test("a song that ends leads on to the next one once", async () => {
  const p = await playing("one", "two", "three");
  const w = p.world;
  const id = cur(p);
  w.sent.length = 0;
  await reportEnded(w.deps, p.player(), id);
  await reportEnded(w.deps, p.player(), id);
  expect(p.waiting).toEqual(["three"]);
  expect(w.playback(PLAYER)).toMatchObject([{ play: { id: cur(p) } }]);
});
test("a failure while away is logged once, as given, and leads on once", async () => {
  const p = await party();
  const w = p.world;
  for (const name of ["one", "two", "three"]) await p.add(owner.id, name);
  const why = "This video is not available";
  const held: HeldPlay = { play: cur(p), state: "failed", hadStarted: false, why };
  await disconnectPlayer(w.deps, p.player());
  await p.connect(held, PLAYER_2);
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id: cur(p), fromSeconds: 0 } }]);
  await reportFailed(w.deps, p.player(PLAYER_2), held.play, why);
  await p.connect(held, connectionId("player-3"));
  expect(logged(p).filter((event) => event.type === "song-failed")).toMatchObject([
    { entry: { song: { title: "one" } }, why },
  ]);
  expect(startedCount(p)).toBe(0);
  expect(p.current?.entry.song.title).toBe("two");
  expect(p.waiting).toEqual(["three"]);
});
test("a song that started and then failed while away is logged as both, before the return", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const held: HeldPlay = { play: cur(p), state: "failed", hadStarted: true, why: "broken" };
  await disconnectPlayer(w.deps, p.player());
  await p.connect(held, PLAYER_2);
  expect(loggedTypes(p).slice(-4)).toEqual([
    "player-lost",
    "song-started",
    "song-failed",
    "player-returned",
  ]);
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: null }]);
});
test("a song that ended while away leads on with one command", async () => {
  const p = await playing("one", "two", "three");
  const w = p.world;
  const held: HeldPlay = { play: cur(p), state: "ended" };
  await disconnectPlayer(w.deps, p.player());
  await p.connect(held, PLAYER_2);
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id: cur(p), fromSeconds: 0 } }]);
  expect(p.waiting).toEqual(["three"]);
  expect(startedCount(p)).toBe(1);
});
test("three failures in a row pause the room and keep the waiting songs", async () => {
  const p = await party();
  const w = p.world;
  for (const name of ["one", "two", "three", "four", "five"]) await p.add(owner.id, name);
  for (let failure = 0; failure < FAILURES_BEFORE_PAUSE; failure++) {
    await reportFailed(w.deps, p.player(), cur(p), "broken");
  }
  expect(p.current).toBeNull();
  expect(p.waiting).toEqual(["four", "five"]);
  expect(w.record(p.room).room.playback.pausedBecause).toBe("failures");
  expect(loggedTypes(p).slice(-2)).toEqual(["song-failed", "paused-after-failures"]);
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: null, isPaused: true });
});
test("a play held as paused that was never seen to start is recorded once, where it is", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await disconnectPlayer(w.deps, p.player());
  await p.connect({ play: id, state: "paused", atSeconds: 12 }, PLAYER_2);
  expect(startedCount(p)).toBe(1);
  expect(p.current).toMatchObject({ id, startDeadline: null, positionSeconds: 12 });
});
test("a third failure held on return pauses the room", async () => {
  const p = await party();
  const w = p.world;
  for (const name of ["one", "two", "three", "four"]) await p.add(owner.id, name);
  await reportFailed(w.deps, p.player(), cur(p), "broken");
  await reportFailed(w.deps, p.player(), cur(p), "broken");
  const held: HeldPlay = { play: cur(p), state: "failed", hadStarted: false, why: "broken" };
  await disconnectPlayer(w.deps, p.player());
  await p.connect(held, PLAYER_2);
  expect(p.current).toBeNull();
  expect(p.waiting).toEqual(["four"]);
  expect(w.record(p.room).room.playback.pausedBecause).toBe("failures");
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: null, isPaused: true }]);
});
test("a song that starts ends the row of failures", async () => {
  const p = await party();
  const w = p.world;
  for (const name of ["one", "two", "three", "four"]) await p.add(owner.id, name);
  await reportFailed(w.deps, p.player(), cur(p), "broken");
  await reportFailed(w.deps, p.player(), cur(p), "broken");
  await reportStarted(w.deps, p.player(), cur(p));
  await reportFailed(w.deps, p.player(), cur(p), "broken");
  expect(p.current?.entry.song.title).toBe("four");
});
test("a position report is saved without a log entry or a command", async () => {
  const p = await playing("one");
  const w = p.world;
  const { roomWrites } = w.count;
  const log = logged(p);
  w.sent.length = 0;
  w.now += 10 * SECOND;
  await reportPosition(w.deps, p.player(), { play: cur(p), seconds: 8, number: 1 });
  expect(p.current).toMatchObject({ positionSeconds: 8, measuredAt: w.now });
  expect(w.count.roomWrites).toBe(roomWrites + 1);
  expect(logged(p)).toEqual(log);
  expect(w.sent.map(({ message }) => message.type)).toEqual(["room"]);
});
test("a playing song saves and sends nothing by itself", async () => {
  const p = await playing("one");
  await p.world.advance(LOOKUP_TIMEOUT_MS); // the mix asked for at the start runs out
  const before = state(p);
  await p.world.advance(2 * MINUTE);
  expect(state(p)).toEqual(before);
});
test("a restarted speaker that never confirms fails the play 60 seconds after its return", async () => {
  const p = await playing("one");
  const w = p.world;
  const id = cur(p);
  await disconnectPlayer(w.deps, p.player());
  await w.advance(10 * MINUTE);
  await p.connect(null, PLAYER_2);
  await w.advance(START_TIMEOUT_MS - 1);
  expect(cur(p)).toBe(id);
  await w.advance(1);
  expect(p.current).toBeNull();
  expect(w.playback(PLAYER_2).at(-1)).toMatchObject({ play: null });
});
test("a speaker holding an earlier play gets the current one from where it was", async () => {
  const states = [
    { state: "loading" },
    { state: "sounding", atSeconds: 99 },
    { state: "paused", atSeconds: 99 },
    { state: "ended" },
    { state: "failed", hadStarted: true, why: "broken" },
  ] as const;
  for (const held of states) {
    const p = await playing("one", "two", "three");
    const w = p.world;
    const earlier = cur(p);
    await reportEnded(w.deps, p.player(), earlier);
    const id = cur(p);
    await reportStarted(w.deps, p.player(), id);
    w.now += 20 * SECOND;
    await disconnectPlayer(w.deps, p.player());
    w.now += MINUTE;
    const log = loggedTypes(p);
    await p.connect({ play: earlier, ...held }, PLAYER_2);
    expect(p.current).toMatchObject({
      id,
      positionSeconds: 20,
      startDeadline: w.now + START_TIMEOUT_MS,
    });
    expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id, fromSeconds: 20 } }]);
    expect(loggedTypes(p)).toEqual([...log, "player-returned"]);
    expect(p.waiting).toEqual(["three"]);
  }
});
test("a speaker that reconnects before its loss is noticed keeps the play it holds", async () => {
  const p = await playing("one");
  const w = p.world;
  const id = cur(p);
  w.now += 20 * SECOND;
  const log = logged(p);
  await p.connect({ play: id, state: "sounding", atSeconds: 18 }, PLAYER_2);
  expect(p.current).toMatchObject({ id, positionSeconds: 18, startDeadline: null });
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id, fromSeconds: 18 } }]);
  await w.advance(2 * MINUTE);
  expect(cur(p)).toBe(id);
  expect(logged(p)).toEqual(log);
});
test("a speaker that restarts before its loss is noticed gets the play again", async () => {
  const p = await playing("one");
  const w = p.world;
  const id = cur(p);
  w.now += 20 * SECOND;
  const log = logged(p);
  await p.connect(null, PLAYER_2);
  expect(p.current).toMatchObject({
    id,
    positionSeconds: 20,
    startDeadline: w.now + START_TIMEOUT_MS,
  });
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id, fromSeconds: 20 } }]);
  await reportStarted(w.deps, p.player(PLAYER_2), id);
  expect(p.current?.startDeadline).toBeNull();
  expect(logged(p)).toEqual(log);
});
test("a speaker may return until just before 3 days, when the room falls asleep", async () => {
  for (const [away, outcome] of [
    [PLAYER_AWAY_MS - 1, { ok: true }],
    [PLAYER_AWAY_MS, { ok: false, reason: "room-sleeping" }],
  ] as const) {
    const p = await playing("one");
    const w = p.world;
    const id = cur(p);
    await disconnectPlayer(w.deps, p.player());
    w.now += away;
    const held: HeldPlay = { play: id, state: "sounding", atSeconds: 5 };
    expect(await p.connect(held, PLAYER_2)).toEqual(outcome);
    expect(w.playback(PLAYER_2)).toMatchObject(outcome.ok ? [{ play: { id } }] : []);
    expect(p.turn).toBe(outcome.ok ? 1 : 2);
  }
});
