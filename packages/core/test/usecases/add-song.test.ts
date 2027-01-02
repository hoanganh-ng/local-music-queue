import { expect, test } from "vitest";
import { type CommandId, type PersonId, personId, playId } from "../../src/domain/ids.ts";
import { RESULTS_KEPT_MS, START_TIMEOUT_MS } from "../../src/domain/limits.ts";
import { addSong } from "../../src/usecases/add-song.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { receiveLookup } from "../../src/usecases/receive-lookup.ts";
import { reportEnded } from "../../src/usecases/report-ended.ts";
import { resolveLink } from "../../src/usecases/resolve-link.ts";
import { runRoomEvent } from "../../src/usecases/run-room-event.ts";
import { searchSongs } from "../../src/usecases/search-songs.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { wakeRoom } from "../../src/usecases/wake-room.ts";
import { ann, owner, Party, PLAYER, paired, party, video } from "./world.ts";

/** Searches for one person and answers, without adding anything. */
async function found(p: Party, person: PersonId, ...names: string[]) {
  const ask = p.from(person);
  await searchSongs(p.world.deps, ask, "a");
  const videos = names.map(video);
  await receiveLookup(p.world.deps, p.player(), { lookup: ask.command, videos });
  return ask.command;
}

function pick(lookup: CommandId, name: string) {
  return { lookup, videoId: video(name).videoId };
}

const playing = (p: Party) => p.current?.entry.song.title ?? null;

test("a repeated add neither queues nor plays again", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await receiveLookup(w.deps, p.player(), { lookup: ask.command, videos: [video("a")] });
  const add = p.from(owner.id);
  const pick = { lookup: ask.command, videoId: video("a").videoId };
  expect(await addSong(w.deps, add, pick)).toEqual({ ok: true });
  const commands = w.playback(PLAYER);
  expect(commands.at(-1)).toMatchObject({ play: { videoId: video("a").videoId, fromSeconds: 0 } });
  expect(await addSong(w.deps, add, pick)).toEqual({ ok: true });
  expect(p.waiting).toEqual([]);
  expect(w.playback(PLAYER)).toEqual(commands);
  expect(await addSong(w.deps, p.from(owner.id), pick)).toEqual({ ok: true });
  expect(p.waiting).toEqual(["a"]);
});
test("adds only what the speaker found for this person", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await receiveLookup(w.deps, p.player(), {
    lookup: ask.command,
    videos: [video("a")],
  });
  const liveAsk = p.from(owner.id);
  await resolveLink(w.deps, liveAsk, video("live").videoId);
  await receiveLookup(w.deps, p.player(), {
    lookup: liveAsk.command,
    videos: [{ ...video("live"), isLive: true }],
  });
  const add = (person: PersonId, name: string, lookup = ask.command) =>
    addSong(w.deps, p.from(person), { lookup, videoId: video(name).videoId });
  expect(await add(ann.id, "a")).toEqual({ ok: false, reason: "search-again" });
  expect(await add(owner.id, "forged")).toEqual({ ok: false, reason: "search-again" });
  expect(await add(owner.id, "live", liveAsk.command)).toEqual({
    ok: false,
    reason: "live-stream",
  });
  expect(await add(personId("stranger"), "a")).toEqual({ ok: false, reason: "not-a-member" });
});

test("with one song playing, five wait and the sixth is refused", async () => {
  const p = await party();
  const w = p.world;
  for (const name of ["playing", "1", "2", "3", "4"]) {
    expect(await p.add(owner.id, name)).toEqual({ ok: true });
  }
  // Found while there was still a slot, because without one a search is refused.
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await receiveLookup(w.deps, p.player(), {
    lookup: ask.command,
    videos: [video("5"), video("6")],
  });
  const add = (name: string) =>
    addSong(w.deps, p.from(owner.id), { lookup: ask.command, videoId: video(name).videoId });
  expect(await add("5")).toEqual({ ok: true });
  expect(await add("6")).toEqual({ ok: false, reason: "limit-reached" });
  expect(playing(p)).toBe("playing");
  expect(p.waiting).toEqual(["1", "2", "3", "4", "5"]);
});
test("two people adding the same song together leave one waiting", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.add(owner.id, "playing");
  const owners = await found(p, owner.id, "a");
  const anns = await found(p, ann.id, "a");
  const outcomes = await Promise.all([
    addSong(w.deps, p.from(owner.id), pick(owners, "a")),
    addSong(w.deps, p.from(ann.id), pick(anns, "a")),
  ]);
  expect(outcomes).toEqual([{ ok: true }, { ok: false, reason: "already-waiting" }]);
  expect(p.waiting).toEqual(["a"]);
});
test("an older or expired result set asks for a new search", async () => {
  const p = await party();
  const w = p.world;
  const searchAgain = { ok: false, reason: "search-again" };
  const older = await found(p, owner.id, "a");
  const newer = await found(p, owner.id, "a");
  expect(await addSong(w.deps, p.from(owner.id), pick(older, "a"))).toEqual(searchAgain);
  w.now += RESULTS_KEPT_MS;
  expect(await addSong(w.deps, p.from(owner.id), pick(newer, "a"))).toEqual(searchAgain);
  expect(playing(p)).toBeNull();
});
test("a refused add changes nothing in the room", async () => {
  const p = await party();
  const w = p.world;
  const lookup = await found(p, owner.id, "a");
  const before = w.record(p.room);
  w.sent.length = 0;
  await addSong(w.deps, p.from(owner.id), pick(lookup, "forged"));
  expect(w.record(p.room)).toEqual(before);
  expect(w.sent).toEqual([]);
});
test("from a new room on, a first search and add play a song", async () => {
  const w = await paired();
  const started = await w.start();
  if (!started.ok) throw new Error(started.reason);
  const p = new Party(w, started.room);
  await p.join(owner);
  await p.connect();
  expect(await p.add(owner.id, "a")).toEqual({ ok: true });
  expect(w.playback(PLAYER).at(-1)).toMatchObject({
    play: { id: p.current?.id, videoId: video("a").videoId, fromSeconds: 0 },
    isPaused: false,
  });
  expect(p.waiting).toEqual([]);
});
test("a start sends one command, and a song that only waits sends none", async () => {
  const p = await party();
  const w = p.world;
  w.sent.length = 0;
  await p.add(owner.id, "a");
  expect(w.playback(PLAYER)).toHaveLength(1);
  await p.add(owner.id, "b");
  expect(w.playback(PLAYER)).toHaveLength(1);
});
test("an added song gets a new entry ID and no page learns whether it was live", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "a");
  const lookup = await found(p, owner.id, "b");
  w.sent.length = 0;
  const add = p.from(owner.id);
  await addSong(w.deps, add, pick(lookup, "b"));
  const [entry] = w.record(p.room).room.playback.queue.entries;
  expect(entry?.id).toMatch(/^id-/);
  expect(entry?.id).not.toBe(add.command);
  expect(entry?.id).not.toBe(p.current?.entry.id);
  expect(w.sent.map(({ message }) => message.type)).toContain("log");
  expect(JSON.stringify([w.sent, w.record(p.room).room])).not.toContain("isLive");
});
test("nothing starts while the speaker is lost, and its return starts the song once", async () => {
  const p = await party();
  const w = p.world;
  const lookup = await found(p, owner.id, "a");
  await disconnectPlayer(w.deps, p.player());
  expect(await addSong(w.deps, p.from(owner.id), pick(lookup, "a"))).toEqual({ ok: true });
  expect(playing(p)).toBeNull();
  w.sent.length = 0;
  await p.connect();
  expect(playing(p)).toBe("a");
  expect(w.playback(PLAYER)).toMatchObject([{ play: { id: p.current?.id } }]);
});
test("nothing starts while the room is paused", async () => {
  const p = await party();
  const w = p.world;
  await runRoomEvent(w.deps, p.room, ({ room }) => room.pause(owner.id, w.now));
  await p.add(owner.id, "a");
  expect(playing(p)).toBeNull();
  expect(p.waiting).toEqual(["a"]);
});
test("a wake-up that fails a start begins the next song", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "a");
  await p.add(owner.id, "b");
  w.sent.length = 0;
  await w.advance(START_TIMEOUT_MS);
  expect(playing(p)).toBe("b");
  expect(w.playback(PLAYER)).toMatchObject([{ play: { id: p.current?.id } }]);
});
test("a player report that ends a song begins the next one", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "a");
  await p.add(owner.id, "b");
  const id = p.current?.id ?? playId("none");
  w.sent.length = 0;
  await reportEnded(w.deps, p.player(), id);
  expect(playing(p)).toBe("b");
  expect(w.playback(PLAYER)).toMatchObject([{ play: { id: p.current?.id } }]);
});
test("a refused action still begins the song that is due", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.add(owner.id, "a");
  await p.add(owner.id, "b");
  w.now += START_TIMEOUT_MS;
  w.sent.length = 0;
  expect(await setVolume(w.deps, p.from(ann.id), 10)).toEqual({ ok: false, reason: "forbidden" });
  expect(playing(p)).toBe("b");
  expect(w.playback(PLAYER)).toMatchObject([{ play: { id: p.current?.id }, volume: 100 }]);
});
test("a closing room starts nothing", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "a");
  await p.add(owner.id, "b");
  const id = p.current?.id ?? playId("none");
  w.sent.length = 0;
  w.failNext = "room.remove"; // keeps the closing record to look at
  await runRoomEvent(w.deps, p.room, ({ room, draft }) => {
    room.reportEnded(id);
    draft.isClosing = true;
    return { ok: true };
  });
  expect(playing(p)).toBeNull();
  expect(p.waiting).toEqual(["b"]);
  expect(w.sent.map(({ message }) => message.type)).toEqual(["room-ended", "room-ended"]);
});
test("an event with nothing to start saves nothing", async () => {
  const p = await party();
  const w = p.world;
  const { roomWrites } = w.count;
  await wakeRoom(w.deps, p.room);
  await wakeRoom(w.deps, p.room);
  expect(w.count.roomWrites).toBe(roomWrites);
});
