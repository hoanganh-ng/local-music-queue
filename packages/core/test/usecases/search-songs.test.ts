import { expect, test } from "vitest";
import { type ConnectionId, commandId, connectionId, pairingId } from "../../src/domain/ids.ts";
import {
  LOOKUP_WINDOW_MS,
  LOOKUPS_PER_WINDOW,
  RESULTS_KEPT_MS,
  RESULTS_PER_LOOKUP,
} from "../../src/domain/limits.ts";
import type { FoundVideo } from "../../src/domain/song.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { endRoom } from "../../src/usecases/end-room.ts";
import type { MemberRequest } from "../../src/usecases/messages.ts";
import { receiveLookup } from "../../src/usecases/receive-lookup.ts";
import { removeSong } from "../../src/usecases/remove-song.ts";
import { resolveLink } from "../../src/usecases/resolve-link.ts";
import { runRoomEvent } from "../../src/usecases/run-room-event.ts";
import { searchSongs } from "../../src/usecases/search-songs.ts";
import { SECOND } from "../domain/builders.ts";
import { ann, ben, owner, Party, PLAYER, paired, party, video, type World } from "./world.ts";

const ownerTab = connectionId("tab-sub-owner");
const annTab = connectionId("tab-sub-ann");
const SECOND_PLAYER = connectionId("player-2");
const offline = { ok: false, reason: "player-offline" };
const notThePlayer = { ok: false, reason: "not-the-player" };

function answer(p: Party, ask: MemberRequest, videos: readonly FoundVideo[] | null) {
  return receiveLookup(p.world.deps, p.player(), { lookup: ask.command, videos });
}

/** What a page was told about its lookups. */
function told(w: World, connection: ConnectionId) {
  return w
    .to(connection)
    .filter((message) => message.type === "results" || message.type === "lookup-failed");
}

function closeTab(w: World, connection: ConnectionId): void {
  w.open.splice(
    w.open.findIndex((page) => page.id === connection),
    1,
  );
}

test("answers only the asker, and the search asked last stays selectable, even in the same millisecond", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const [older, newer] = [p.from(ann.id), p.from(ann.id)];
  await searchSongs(w.deps, older, "a");
  await searchSongs(w.deps, newer, "b");
  await receiveLookup(w.deps, p.player(), { lookup: newer.command, videos: [video("b")] });
  await receiveLookup(w.deps, p.player(), { lookup: older.command, videos: [video("a")] });
  const seen = (tab: string) =>
    w.to(connectionId(tab)).filter((message) => message.type === "results");
  expect(seen("tab-sub-ann")).toHaveLength(2);
  expect(seen("tab-sub-owner")).toEqual([]);
  expect(w.record(p.room).results).toMatchObject([{ lookup: newer.command }]);
  expect(await p.openTab(ann)).toMatchObject({
    results: { lookup: newer.command, videos: [video("b")] },
  });
  expect(await p.openTab(owner)).toMatchObject({ results: null });
});
test("a link brings only the video it names", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await resolveLink(w.deps, ask, video("a").videoId);
  await receiveLookup(w.deps, p.player(), {
    lookup: ask.command,
    videos: [video("b"), video("a"), video("a")],
  });
  expect(w.record(p.room).results).toMatchObject([{ videos: [video("a")] }]);
});
test("an answer at fifteen seconds is too late", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  w.now += 15 * SECOND;
  await receiveLookup(w.deps, p.player(), { lookup: ask.command, videos: [video("a")] });
  const told = w
    .to(ask.connection)
    .filter((message) => message.type === "results" || message.type === "lookup-failed");
  expect(told).toEqual([{ type: "lookup-failed", lookup: ask.command, reason: "timed-out" }]);
});
test("the eleventh lookup in a minute is refused, across tabs and kinds", async () => {
  const p = await party();
  const w = p.world;
  await p.openTab(owner, connectionId("tab-2"));
  for (let i = 0; i < 5; i++) {
    await searchSongs(w.deps, p.from(owner.id), "a");
    await resolveLink(w.deps, p.from(owner.id, connectionId("tab-2")), video("a").videoId);
  }
  w.sent.length = 0;
  expect(await searchSongs(w.deps, p.from(owner.id), "a")).toEqual({
    ok: false,
    reason: "too-many-lookups",
  });
  expect(w.to(PLAYER)).toEqual([]);
});

test("a search waits for the speaker's first connection", async () => {
  const w = await paired();
  const started = await w.start();
  if (!started.ok) throw new Error(started.reason);
  const p = new Party(w, started.room);
  await p.join(owner);
  expect(await searchSongs(w.deps, p.from(owner.id), "a")).toEqual(offline);
  await p.connect();
  const ask = p.from(owner.id);
  expect(await searchSongs(w.deps, ask, "a")).toEqual({ ok: true });
  expect(w.to(PLAYER).at(-1)).toEqual({ type: "search", lookup: ask.command, text: "a" });
});
test("a link asks the player for its one video", async () => {
  const p = await party();
  const { videoId } = video("a");
  const ask = p.from(owner.id);
  expect(await resolveLink(p.world.deps, ask, videoId)).toEqual({ ok: true });
  expect(p.world.to(PLAYER).at(-1)).toEqual({ type: "resolve", lookup: ask.command, videoId });
});
test("a search that cannot be saved is not sent to the player", async () => {
  const p = await party();
  const w = p.world;
  w.sent.length = 0;
  w.failNext = "room.change";
  await expect(searchSongs(w.deps, p.from(owner.id), "a")).rejects.toThrow();
  expect(w.sent).toEqual([]);
  expect(w.record(p.room)).toMatchObject({ lookups: [], askedAt: [], lookupCount: 0 });
});
test("a repeated search is not sent again and uses no slot", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  const before = w.record(p.room);
  w.sent.length = 0;
  expect(await searchSongs(w.deps, ask, "a")).toEqual({ ok: true });
  expect(w.to(PLAYER)).toEqual([]);
  expect(w.record(p.room)).toEqual(before);
});
test("a stranger cannot search", async () => {
  const p = await party();
  const w = p.world;
  const stranger = p.from(ben.id);
  w.open.push({ id: stranger.connection, person: ben.id, room: p.room });
  w.sent.length = 0;
  expect(await searchSongs(w.deps, stranger, "a")).toEqual({ ok: false, reason: "not-a-member" });
  expect(w.sent).toEqual([]);
});
test("searches answered in the order asked also leave the newer one", async () => {
  const p = await party();
  const w = p.world;
  const [older, newer] = [p.from(owner.id), p.from(owner.id)];
  await searchSongs(w.deps, older, "a");
  await searchSongs(w.deps, newer, "b");
  await answer(p, older, [video("a")]);
  await answer(p, newer, [video("b")]);
  expect(w.record(p.room).results).toMatchObject([{ lookup: newer.command, videos: [video("b")] }]);
});
test("each person keeps their own results", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const [owners, anns] = [p.from(owner.id), p.from(ann.id)];
  await searchSongs(w.deps, owners, "a");
  await searchSongs(w.deps, anns, "b");
  await answer(p, anns, [video("b")]);
  await answer(p, owners, [video("a")]);
  expect(await p.openTab(owner)).toMatchObject({ results: { videos: [video("a")] } });
  expect(await p.openTab(ann)).toMatchObject({ results: { videos: [video("b")] } });
});
test("a link answered only with other videos gives empty results", async () => {
  const p = await party();
  const ask = p.from(owner.id);
  await resolveLink(p.world.deps, ask, video("a").videoId);
  await answer(p, ask, [video("b")]);
  expect(told(p.world, ownerTab)).toEqual([{ type: "results", lookup: ask.command, videos: [] }]);
});
test("a search that finds nothing gives empty results", async () => {
  const p = await party();
  const ask = p.from(owner.id);
  await searchSongs(p.world.deps, ask, "a");
  await answer(p, ask, []);
  expect(told(p.world, ownerTab)).toEqual([{ type: "results", lookup: ask.command, videos: [] }]);
  await p.world.advance(15 * SECOND);
  expect(told(p.world, ownerTab)).toHaveLength(1);
});
test("twelve videos are cut to the first ten", async () => {
  const p = await party();
  const ask = p.from(owner.id);
  await searchSongs(p.world.deps, ask, "a");
  const videos = Array.from({ length: 12 }, (_, i) => video(`song-${i}`));
  await answer(p, ask, videos);
  const kept = videos.slice(0, RESULTS_PER_LOOKUP);
  expect(told(p.world, ownerTab)).toMatchObject([{ videos: kept }]);
  expect(p.world.record(p.room).results).toMatchObject([{ videos: kept }]);
});
test("a search leaves out live streams and still fills ten places", async () => {
  const p = await party();
  const ask = p.from(owner.id);
  await searchSongs(p.world.deps, ask, "a");
  const videos = Array.from({ length: 15 }, (_, i) => ({
    ...video(`song-${i}`),
    isLive: i < 5,
  }));
  await answer(p, ask, videos);
  const kept = videos.slice(5);
  expect(told(p.world, ownerTab)).toMatchObject([{ videos: kept }]);
  expect(p.world.record(p.room).results).toMatchObject([{ videos: kept }]);
});
test("a pasted live stream is still shown", async () => {
  const p = await party();
  const ask = p.from(owner.id);
  const live = { ...video("a"), isLive: true };
  await resolveLink(p.world.deps, ask, live.videoId);
  await answer(p, ask, [live]);
  expect(told(p.world, ownerTab)).toEqual([
    { type: "results", lookup: ask.command, videos: [live] },
  ]);
});
test("a search of 201 characters is refused and uses no slot", async () => {
  const p = await party();
  const w = p.world;
  expect(await searchSongs(w.deps, p.from(owner.id), "x".repeat(200))).toEqual({ ok: true });
  const { askedAt } = w.record(p.room);
  expect(await searchSongs(w.deps, p.from(owner.id), "x".repeat(201))).toEqual({
    ok: false,
    reason: "search-too-long",
  });
  expect(w.record(p.room).askedAt).toEqual(askedAt);
});
test("a failed answer tells only the asker and keeps their earlier results", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const [found, failed] = [p.from(ann.id), p.from(ann.id)];
  await searchSongs(w.deps, found, "a");
  await answer(p, found, [video("a")]);
  await searchSongs(w.deps, failed, "b");
  w.sent.length = 0;
  await answer(p, failed, null);
  const message = { type: "lookup-failed", lookup: failed.command, reason: "player-failed" };
  expect(w.sent).toEqual([{ to: annTab, message }]);
  expect(w.record(p.room)).toMatchObject({ lookups: [], results: [{ lookup: found.command }] });
});
test("an answer after the speaker reconnects counts, but only from its new connection", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await disconnectPlayer(w.deps, p.player());
  await p.connect(null, SECOND_PLAYER);
  const reply = { lookup: ask.command, videos: [video("a")] };
  expect(await receiveLookup(w.deps, p.player(), reply)).toEqual(notThePlayer);
  const otherPairing = { ...p.player(SECOND_PLAYER), pairing: pairingId("other") };
  expect(await receiveLookup(w.deps, otherPairing, reply)).toEqual(notThePlayer);
  expect(told(w, ownerTab)).toEqual([]);
  expect(await receiveLookup(w.deps, p.player(SECOND_PLAYER), reply)).toEqual({ ok: true });
  expect(told(w, ownerTab)).toEqual([{ type: "results", ...reply }]);
});
test("an unknown or repeated answer changes nothing", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await answer(p, ask, [video("a")]);
  const before = w.record(p.room);
  w.sent.length = 0;
  w.now += SECOND;
  expect(await answer(p, ask, [video("b")])).toEqual({ ok: true });
  expect(await answer(p, { ...ask, command: commandId("unknown") }, null)).toEqual({ ok: true });
  expect(w.record(p.room)).toEqual(before);
  expect(w.sent).toEqual([]);
});
test("a lookup times out by the room's wake-up alone", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await w.advance(15 * SECOND - 1);
  expect(told(w, ownerTab)).toEqual([]);
  await w.advance(1);
  expect(told(w, ownerTab)).toEqual([
    { type: "lookup-failed", lookup: ask.command, reason: "timed-out" },
  ]);
  expect(w.record(p.room).lookups).toEqual([]);
});
test("an offline speaker is refused and uses no slot", async () => {
  const p = await party();
  const w = p.world;
  await disconnectPlayer(w.deps, p.player());
  w.sent.length = 0;
  for (let i = 0; i <= LOOKUPS_PER_WINDOW; i++) {
    expect(await searchSongs(w.deps, p.from(owner.id), "a")).toEqual(offline);
  }
  expect(w.to(PLAYER)).toEqual([]);
  expect(w.record(p.room)).toMatchObject({ askedAt: [], lookupCount: 0, lookups: [] });
  await p.connect();
  expect(await searchSongs(w.deps, p.from(owner.id), "a")).toEqual({ ok: true });
});
test("someone with five songs waiting cannot search until one of them leaves the queue", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  for (const name of ["1", "2", "3", "4", "5", "6"]) await p.add(owner.id, name);
  expect(p.waiting).toHaveLength(5); // the first one plays
  w.sent.length = 0;
  const before = w.record(p.room);
  const full = { ok: false, reason: "limit-reached" };
  expect(await searchSongs(w.deps, p.from(owner.id), "a")).toEqual(full);
  expect(await resolveLink(w.deps, p.from(owner.id), video("a").videoId)).toEqual(full);
  expect(w.to(PLAYER)).toEqual([]);
  expect(w.record(p.room)).toMatchObject({ lookupCount: before.lookupCount, lookups: [] });
  expect(await searchSongs(w.deps, p.from(ann.id), "a")).toEqual({ ok: true });
  const next = w.record(p.room).room.playback.queue.entries[0];
  if (next === undefined) throw new Error("Nothing waits");
  await removeSong(w.deps, p.from(owner.id), next.id);
  expect(await searchSongs(w.deps, p.from(owner.id), "a")).toEqual({ ok: true });
});
test("a lookup over the limit uses no slot, and one person's limit is not another's", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const start = w.now;
  for (let i = 0; i < LOOKUPS_PER_WINDOW; i++) await searchSongs(w.deps, p.from(owner.id), "a");
  w.now += SECOND;
  const { askedAt, lookupCount, lookups } = w.record(p.room);
  expect(await searchSongs(w.deps, p.from(owner.id), "a")).toMatchObject({ ok: false });
  expect(w.record(p.room)).toMatchObject({ askedAt, lookupCount, lookups });
  expect(await searchSongs(w.deps, p.from(ann.id), "a")).toEqual({ ok: true });
  w.now = start + LOOKUP_WINDOW_MS;
  expect(await searchSongs(w.deps, p.from(owner.id), "a")).toEqual({ ok: true });
});
test("keeps request times only for people who asked within the last minute", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.join(ben);
  await searchSongs(w.deps, p.from(ann.id), "a");
  w.now += SECOND;
  await searchSongs(w.deps, p.from(ben.id), "a");
  w.now += LOOKUP_WINDOW_MS - SECOND;
  await searchSongs(w.deps, p.from(owner.id), "a");
  expect(w.record(p.room).askedAt).toEqual([
    [ben.id, [w.now - LOOKUP_WINDOW_MS + SECOND]],
    [owner.id, [w.now]],
  ]);
});
test("an answer after the room ended creates nothing", async () => {
  const p = await party();
  const w = p.world;
  const [ask, from] = [p.from(owner.id), p.player()];
  await searchSongs(w.deps, ask, "a");
  await endRoom(w.deps, p.from(owner.id));
  w.sent.length = 0;
  const reply = { lookup: ask.command, videos: [video("a")] };
  expect(await receiveLookup(w.deps, from, reply)).toEqual({ ok: false, reason: "room-ended" });
  expect(w.rooms.size).toBe(0);
  expect(w.sent).toEqual([]);
});
test("an answer whose page has closed is sent to nobody and waits for that person", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const ask = p.from(ann.id);
  await searchSongs(w.deps, ask, "a");
  closeTab(w, annTab);
  w.sent.length = 0;
  await answer(p, ask, [video("a")]);
  expect(w.sent).toEqual([]);
  const results = { lookup: ask.command, videos: [video("a")] };
  expect(await p.openTab(ann, connectionId("tab-3"))).toMatchObject({ results });
  expect(await p.openTab(owner)).toMatchObject({ results: null });
});
test("an answer or a failure reaches a page that reconnected by itself, once and only for that person", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.join(ben);
  const [found, failed, late] = [p.from(ann.id), p.from(ann.id), p.from(ann.id)];
  for (const ask of [found, failed, late]) await searchSongs(w.deps, ask, "a");
  closeTab(w, annTab);
  const again = connectionId("tab-again");
  await p.openTab(ann, again);
  w.sent.length = 0;
  await answer(p, found, [video("a")]);
  await answer(p, failed, null);
  await w.advance(15 * SECOND);
  expect(w.sent).toEqual([
    { to: again, message: { type: "results", lookup: found.command, videos: [video("a")] } },
    {
      to: again,
      message: { type: "lookup-failed", lookup: failed.command, reason: "player-failed" },
    },
    { to: again, message: { type: "lookup-failed", lookup: late.command, reason: "timed-out" } },
  ]);
});
test("an answer reaches the new page while the lost one still looks open", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const ask = p.from(ann.id);
  await searchSongs(w.deps, ask, "a");
  w.dead.add(annTab);
  const again = connectionId("tab-again");
  await p.openTab(ann, again);
  await answer(p, ask, [video("a")]);
  expect(told(w, again)).toEqual([{ type: "results", lookup: ask.command, videos: [video("a")] }]);
});
test("a timeout whose page has closed is sent to nobody", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await searchSongs(w.deps, p.from(ann.id), "a");
  closeTab(w, annTab);
  w.sent.length = 0;
  await w.advance(15 * SECOND);
  expect(w.sent).toEqual([]);
});
test("an answer that cannot be delivered waits for that person", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const ask = p.from(ann.id);
  await searchSongs(w.deps, ask, "a");
  w.dead.add(annTab);
  expect(await answer(p, ask, [video("a")])).toEqual({ ok: true });
  const results = { lookup: ask.command, videos: [video("a")] };
  expect(await p.openTab(ann, connectionId("tab-3"))).toMatchObject({ results });
  expect(await p.openTab(owner)).toMatchObject({ results: null });
});
test("results are gone after ten minutes", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await answer(p, ask, [video("a")]);
  w.now += RESULTS_KEPT_MS - 1;
  expect(await p.openTab(owner)).toMatchObject({ results: { lookup: ask.command } });
  w.now += 1;
  expect(await p.openTab(owner)).toMatchObject({ results: null });
  expect(w.record(p.room).results).toEqual([]);
});
test("lookups add no log entry and show nothing to anyone else", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const screen = connectionId("screen-1");
  w.open.push({ id: screen, person: "screen", room: p.room });
  const { logCount } = w.record(p.room);
  w.sent.length = 0;
  const [search, link, failing, late] = [
    p.from(ann.id),
    p.from(ann.id),
    p.from(ann.id),
    p.from(ann.id),
  ];
  await searchSongs(w.deps, search, "a");
  await answer(p, search, [video("a")]);
  await resolveLink(w.deps, link, video("b").videoId);
  await answer(p, link, [video("b")]);
  await searchSongs(w.deps, failing, "c");
  await answer(p, failing, null);
  await searchSongs(w.deps, late, "d");
  await w.advance(15 * SECOND);
  expect(told(w, annTab)).toHaveLength(4);
  expect(new Set(w.sent.map(({ to }) => to))).toEqual(new Set([PLAYER, annTab]));
  expect(w.record(p.room).logCount).toBe(logCount);
  // A room event of another kind must not carry it along either.
  await runRoomEvent(w.deps, p.room, ({ room }) => room.setVolume(40));
  expect(JSON.stringify([w.to(ownerTab), w.to(screen)])).not.toContain(video("b").videoId);
});
