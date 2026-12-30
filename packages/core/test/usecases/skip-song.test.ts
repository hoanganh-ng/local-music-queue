import { expect, test } from "vitest";
import { connectionId, playId } from "../../src/domain/ids.ts";
import { FAILURES_BEFORE_PAUSE, START_TIMEOUT_MS } from "../../src/domain/limits.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { pauseRoom } from "../../src/usecases/pause-room.ts";
import { reportFailed } from "../../src/usecases/report-failed.ts";
import { reportStarted } from "../../src/usecases/report-started.ts";
import { resumeRoom } from "../../src/usecases/resume-room.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { skipSong } from "../../src/usecases/skip-song.ts";
import { SECOND } from "../domain/builders.ts";
import { ann, cur, follow, owner, type Party, PLAYER, party, startedCount } from "./world.ts";

const PLAYER_2 = connectionId("player-2");
const ok = { ok: true };
const stale = { ok: false, reason: "stale-play" };

const logged = (p: Party) => p.world.rooms.get(p.room)?.log.map((entry) => entry.event) ?? [];
const pausedBecause = (p: Party) => p.world.record(p.room).room.playback.pausedBecause;

/** A party with these songs added, the first of them confirmed as started. */
async function playing(...names: string[]): Promise<Party> {
  const p = await party();
  for (const name of names) await p.add(owner.id, name);
  await reportStarted(p.world.deps, p.player(), cur(p));
  return p;
}

test("a second tap on skip spares the next song", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await p.add(owner.id, "two");
  const seen = cur(p);
  expect(await skipSong(w.deps, p.from(owner.id), seen)).toEqual({ ok: true });
  expect(await skipSong(w.deps, p.from(owner.id), seen)).toEqual({
    ok: false,
    reason: "stale-play",
  });
  expect(await pauseRoom(w.deps, p.from(owner.id), seen)).toEqual({
    ok: false,
    reason: "stale-play",
  });
  expect(p.current?.entry.song.title).toBe("two");
});
test("skipping the last song stops the speaker", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await skipSong(w.deps, p.from(owner.id), cur(p));
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: null });
  const numbers = w.playback(PLAYER).map((command) => command.number);
  expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  expect(new Set(numbers).size).toBe(numbers.length);
});
test("a volume change that overtakes a skip still starts the right song once", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await p.add(owner.id, "two");
  const one = cur(p);
  const before = w.playback(PLAYER);
  await skipSong(w.deps, p.from(owner.id), one);
  await setVolume(w.deps, p.from(owner.id), 20);
  const [skip, volume, ...rest] = w.playback(PLAYER).slice(before.length);
  if (skip === undefined || volume === undefined) throw new Error("no commands");
  expect(rest).toEqual([]);
  expect(follow([...before, volume, skip, volume, skip])).toEqual({
    started: [one, cur(p)],
    playing: cur(p),
    isPaused: false,
    volume: 20,
  });
});
test("guests are refused each control, whatever play they saw", async () => {
  const p = await playing("one", "two");
  const w = p.world;
  await p.join(ann);
  const forbidden = { ok: false, reason: "forbidden" };
  const before = w.record(p.room).room;
  for (const seen of [cur(p), playId("old")]) {
    expect(await skipSong(w.deps, p.from(ann.id), seen)).toEqual(forbidden);
    expect(await pauseRoom(w.deps, p.from(ann.id), seen)).toEqual(forbidden);
    expect(await resumeRoom(w.deps, p.from(ann.id), seen)).toEqual(forbidden);
  }
  expect(w.record(p.room).room.playback).toEqual(before.playback);
});
test("a control for another play, or for none while a song plays, is stale", async () => {
  const p = await playing("one");
  const w = p.world;
  for (const seen of [null, playId("old")]) {
    expect(await pauseRoom(w.deps, p.from(owner.id), seen)).toEqual(stale);
    expect(await resumeRoom(w.deps, p.from(owner.id), seen)).toEqual(stale);
  }
  expect(pausedBecause(p)).toBeNull();
});
test("with nothing playing, only no play seen is current", async () => {
  const p = await party();
  const w = p.world;
  const gone = playId("gone");
  expect(await skipSong(w.deps, p.from(owner.id), gone)).toEqual({
    ok: false,
    reason: "nothing-playing",
  });
  expect(await pauseRoom(w.deps, p.from(owner.id), gone)).toEqual(stale);
  expect(await resumeRoom(w.deps, p.from(owner.id), gone)).toEqual(stale);
  expect(await pauseRoom(w.deps, p.from(owner.id), null)).toEqual(ok);
  expect(await resumeRoom(w.deps, p.from(owner.id), null)).toEqual(ok);
});
test("a repeated pause or resume is refused and logged once", async () => {
  const p = await playing("one");
  const w = p.world;
  const seen = cur(p);
  const log = logged(p);
  expect(await resumeRoom(w.deps, p.from(owner.id), seen)).toEqual({
    ok: false,
    reason: "not-paused",
  });
  expect(await pauseRoom(w.deps, p.from(owner.id), seen)).toEqual(ok);
  expect(await pauseRoom(w.deps, p.from(owner.id), seen)).toEqual({
    ok: false,
    reason: "already-paused",
  });
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: { id: seen }, isPaused: true });
  expect(await resumeRoom(w.deps, p.from(owner.id), seen)).toEqual(ok);
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: { id: seen }, isPaused: false });
  expect(logged(p).slice(log.length)).toEqual([
    { type: "paused", by: owner.id },
    { type: "resumed", by: owner.id },
  ]);
});
test("a direct skip is logged with who did it", async () => {
  const p = await playing("one");
  await skipSong(p.world.deps, p.from(owner.id), cur(p));
  expect(logged(p).at(-1)).toMatchObject({
    type: "song-skipped",
    by: owner.id,
    entry: { song: { title: "one" } },
  });
});
test("a song paused while loading keeps its deadline, and once confirmed stays paused", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  const deadline = w.now + START_TIMEOUT_MS;
  w.now += 10 * SECOND;
  await pauseRoom(w.deps, p.from(owner.id), id);
  expect(p.current).toMatchObject({ isPaused: true, startDeadline: deadline });
  await reportStarted(w.deps, p.player(), id);
  await w.advance(2 * START_TIMEOUT_MS);
  expect(p.current).toMatchObject({ id, isPaused: true, startDeadline: null });
  expect(pausedBecause(p)).toBe("owner");
});
test("a song paused while loading still fails if never confirmed", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await pauseRoom(w.deps, p.from(owner.id), cur(p));
  await w.advance(START_TIMEOUT_MS);
  expect(p.current).toBeNull();
});
test("resuming after three failures starts exactly one waiting song", async () => {
  const p = await party();
  const w = p.world;
  for (const name of ["one", "two", "three", "four", "five"]) await p.add(owner.id, name);
  for (let failure = 0; failure < FAILURES_BEFORE_PAUSE; failure++) {
    await reportFailed(w.deps, p.player(), cur(p), "broken");
  }
  w.sent.length = 0;
  expect(await resumeRoom(w.deps, p.from(owner.id), null)).toEqual(ok);
  expect(p.current?.entry.song.title).toBe("four");
  expect(p.waiting).toEqual(["five"]);
  expect(w.playback(PLAYER)).toMatchObject([{ play: { id: cur(p) }, isPaused: false }]);
});
test("while paused an added song waits and nothing is commanded", async () => {
  const p = await party();
  const w = p.world;
  await pauseRoom(w.deps, p.from(owner.id), null);
  w.sent.length = 0;
  await p.add(owner.id, "one");
  expect(p.current).toBeNull();
  expect(p.waiting).toEqual(["one"]);
  expect(w.playback(PLAYER)).toEqual([]);
});
test("a paused song held through a disconnection stays paused where it is", async () => {
  const p = await playing("one");
  const w = p.world;
  const id = cur(p);
  await pauseRoom(w.deps, p.from(owner.id), id);
  await disconnectPlayer(w.deps, p.player());
  w.now += 2 * START_TIMEOUT_MS;
  await p.connect({ play: id, state: "paused", atSeconds: 50 }, PLAYER_2);
  expect(p.current).toMatchObject({
    id,
    isPaused: true,
    positionSeconds: 50,
    startDeadline: null,
  });
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id, fromSeconds: 50 }, isPaused: true }]);
  expect(startedCount(p)).toBe(1);
});
test("a pause made while the speaker is away reaches it on return", async () => {
  const p = await playing("one");
  const w = p.world;
  const id = cur(p);
  await disconnectPlayer(w.deps, p.player());
  expect(await pauseRoom(w.deps, p.from(owner.id), id)).toEqual(ok);
  await p.connect({ play: id, state: "sounding", atSeconds: 30 }, PLAYER_2);
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id }, isPaused: true }]);
});
test("a resume made while the speaker is away reaches it on return", async () => {
  const p = await playing("one");
  const w = p.world;
  const id = cur(p);
  await pauseRoom(w.deps, p.from(owner.id), id);
  await disconnectPlayer(w.deps, p.player());
  expect(await resumeRoom(w.deps, p.from(owner.id), id)).toEqual(ok);
  await p.connect({ play: id, state: "paused", atSeconds: 30 }, PLAYER_2);
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id }, isPaused: false }]);
});
test("a speaker that restarts while paused gets the play, its position and the pause", async () => {
  const p = await playing("one");
  const w = p.world;
  const id = cur(p);
  w.now += 20 * SECOND;
  await pauseRoom(w.deps, p.from(owner.id), id);
  await disconnectPlayer(w.deps, p.player());
  w.now += 60 * SECOND;
  await p.connect(null, PLAYER_2);
  expect(w.playback(PLAYER_2)).toMatchObject([{ play: { id, fromSeconds: 20 }, isPaused: true }]);
});
