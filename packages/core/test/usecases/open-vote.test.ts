import { expect, test } from "vitest";
import { connectionId, personId, roomId } from "../../src/domain/ids.ts";
import { VOTE_COOLDOWN_MS, VOTE_LENGTH_MS } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import type { Choice } from "../../src/domain/skip-vote.ts";
import { castVote } from "../../src/usecases/cast-vote.ts";
import { connectMember } from "../../src/usecases/connect-member.ts";
import { disconnectMember } from "../../src/usecases/disconnect-member.ts";
import { openVote } from "../../src/usecases/open-vote.ts";
import { readActivity } from "../../src/usecases/read-activity.ts";
import { reportEnded } from "../../src/usecases/report-ended.ts";
import { reportFailed } from "../../src/usecases/report-failed.ts";
import { reportStarted } from "../../src/usecases/report-started.ts";
import type { RoomView } from "../../src/usecases/room-view.ts";
import { skipSong } from "../../src/usecases/skip-song.ts";
import { watchRoom } from "../../src/usecases/watch-room.ts";
import { HOUR, SECOND } from "../domain/builders.ts";
import { ann, ben, cur, owner, type Party, PLAYER, party } from "./world.ts";

const cat: Profile = { id: personId("sub-cat"), name: "Cat", picture: null };
const dan: Profile = { id: personId("sub-dan"), name: "Dan", picture: null };
const ok = { ok: true };
const refused = (reason: string) => ({ ok: false, reason });
const SCREEN = connectionId("tv");

const tab = (person: Profile) => connectionId(`tab-${person.id}`);

/** A party with these guests, and these songs added by the owner, the first of them started. */
async function listening(guests: Profile[], ...songs: string[]): Promise<Party> {
  const p = await party();
  for (const guest of guests) await p.join(guest);
  for (const name of songs) await p.add(owner.id, name);
  await reportStarted(p.world.deps, p.player(), cur(p));
  return p;
}

async function voting(): Promise<Party> {
  const p = await party();
  await p.join(ann);
  await p.join(ben);
  await p.add(ann.id, "one");
  await reportStarted(p.world.deps, p.player(), cur(p));
  expect(await openVote(p.world.deps, p.from(ann.id), cur(p))).toEqual({ ok: true });
  return p;
}

const open = (p: Party, by: Profile, seen = cur(p)) => openVote(p.world.deps, p.from(by.id), seen);
const cast = (p: Party, by: Profile, choice: Choice, seen = cur(p)) =>
  castVote(p.world.deps, p.from(by.id), seen, choice);

/** The person's view as a page that reconnects would get it. */
async function viewOf(p: Party, person: Profile): Promise<RoomView> {
  const request = { room: p.room, profile: person, isDeliberate: false };
  const answer = await connectMember(p.world.deps, request);
  if (!answer.ok) throw new Error(answer.reason);
  return answer.view;
}

async function screenOf(p: Party) {
  const answer = await watchRoom(p.world.deps, p.room);
  if (!answer.ok) throw new Error(answer.reason);
  return answer.view;
}

const logged = (p: Party) => p.world.rooms.get(p.room)?.log.map((entry) => entry.event) ?? [];

test("a ballot at the deadline is too late, even before the alarm", async () => {
  const p = await voting();
  const seen = cur(p);
  p.world.now += 30 * SECOND;
  expect(await castVote(p.world.deps, p.from(ben.id), seen, "skip")).toEqual({
    ok: false,
    reason: "no-vote",
  });
  expect(cur(p)).toBe(seen);
  expect(await openVote(p.world.deps, p.from(ben.id), seen)).toEqual({
    ok: false,
    reason: "already-kept",
  });
});
test("a majority skips at once and a late ballot spares what follows", async () => {
  const p = await voting();
  const w = p.world;
  const seen = cur(p);
  expect(await castVote(w.deps, p.from(ben.id), seen, "skip")).toEqual({ ok: true });
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: null });
  await p.add(owner.id, "two");
  expect(await castVote(w.deps, p.from(ben.id), seen, "skip")).toEqual({
    ok: false,
    reason: "no-vote",
  });
  expect(p.current?.entry.song.title).toBe("two");
});
test("a guest who reconnected by themselves still counts two hours later", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.join(ben);
  w.open.splice(
    w.open.findIndex((open) => open.person === ann.id),
    1,
  );
  await disconnectMember(w.deps, {
    room: p.room,
    person: ann.id,
    connection: connectionId("tab-sub-ann"),
  });
  await p.openTab(ann);
  w.now += 2 * HOUR;
  await p.add(ben.id, "one");
  expect(await openVote(w.deps, p.from(ben.id), cur(p))).toEqual({ ok: true });
});

test("the vote is blocked for a lone guest, then open, then blocked once the song is kept", async () => {
  const p = await listening([ann], "one");
  expect((await viewOf(p, ann)).voteBlocked).toBe("too-few-guests");
  expect(await open(p, ann)).toEqual(refused("too-few-guests"));
  await p.join(ben);
  expect((await viewOf(p, ann)).voteBlocked).toBeNull();
  expect(await open(p, ann)).toEqual(ok);
  await p.world.advance(VOTE_LENGTH_MS);
  expect(await viewOf(p, ann)).toMatchObject({ vote: null, voteBlocked: "already-kept" });
  expect((await viewOf(p, ben)).voteBlocked).toBe("already-kept");
});

test("the owner can neither open nor cast, whatever the room would say", async () => {
  const p = await party();
  const forbidden = refused("forbidden");
  expect(await open(p, owner)).toEqual(forbidden);
  expect(await cast(p, owner, "skip")).toEqual(forbidden);
  await p.join(ann);
  await p.join(ben);
  await p.add(owner.id, "one");
  expect(await open(p, owner)).toEqual(forbidden);
  await open(p, ann);
  const before = p.world.record(p.room).room.voting;
  expect(await cast(p, owner, "skip")).toEqual(forbidden);
  expect(p.world.record(p.room).room.voting).toEqual(before);
  expect((await viewOf(p, owner)).voteBlocked).toBeNull();
});

test("someone who is not a member, or whose room ended, cannot vote", async () => {
  const p = await voting();
  const w = p.world;
  w.open.push({ id: tab(cat), person: cat.id, room: p.room });
  expect(await open(p, cat)).toEqual(refused("not-a-member"));
  expect(await cast(p, cat, "skip")).toEqual(refused("not-a-member"));
  const gone = { ...p.from(ben.id), room: roomId("gone") };
  expect(await openVote(w.deps, gone, cur(p))).toEqual(refused("room-ended"));
  expect(await castVote(w.deps, gone, cur(p), "skip")).toEqual(refused("room-ended"));
});

test("the room's reasons for refusing a vote reach the voter unchanged", async () => {
  const p = await listening([ann, ben, cat, dan], "one", "two");
  const first = cur(p);
  expect(await cast(p, ann, "skip")).toEqual(refused("no-vote"));
  await open(p, ann);
  expect(await open(p, ben)).toEqual(refused("vote-running"));
  expect(await open(p, ben, cur(await party()))).toEqual(refused("stale-play"));
  await skipSong(p.world.deps, p.from(owner.id), first);
  expect(await open(p, ben, first)).toEqual(refused("stale-play"));
  expect(await open(p, ann)).toEqual(refused("opened-recently"));
  await skipSong(p.world.deps, p.from(owner.id), cur(p));
  expect(await open(p, ben, first)).toEqual(refused("nothing-playing"));
});

test("a guest may open another vote once the cooldown has passed", async () => {
  const p = await listening([ann, ben], "one", "two");
  await open(p, ann);
  await skipSong(p.world.deps, p.from(owner.id), cur(p));
  await reportStarted(p.world.deps, p.player(), cur(p));
  p.world.now += VOTE_COOLDOWN_MS;
  expect(await open(p, ann)).toEqual(ok);
});

test("one person on two tabs has one vote and can change it", async () => {
  const p = await listening([ann, ben], "one");
  const second = connectionId("tab-2");
  await p.openTab(ann, second);
  await open(p, ann);
  p.world.sent.length = 0;
  const change = p.from(ann.id, second);
  expect(await castVote(p.world.deps, change, cur(p), "keep")).toEqual(ok);
  const view = { type: "room", view: { vote: { totals: { skip: 0, keep: 1 }, mine: "keep" } } };
  for (const page of [tab(ann), second]) expect(p.world.to(page)).toMatchObject([view]);
  expect(await cast(p, ann, "skip")).toEqual(ok);
  expect((await viewOf(p, ann)).vote).toMatchObject({ totals: { skip: 1, keep: 0 } });
});

test("a repeated open or ballot changes nothing", async () => {
  const p = await listening([ann, ben], "one");
  const w = p.world;
  const opening = p.from(ann.id);
  expect(await openVote(w.deps, opening, cur(p))).toEqual(ok);
  const keeping = p.from(ann.id);
  expect(await castVote(w.deps, keeping, cur(p), "keep")).toEqual(ok);
  await cast(p, ann, "skip");
  const before = w.record(p.room).room.voting;
  expect(await openVote(w.deps, opening, cur(p))).toEqual(ok);
  expect(await castVote(w.deps, keeping, cur(p), "keep")).toEqual(ok);
  expect(w.record(p.room).room.voting).toEqual(before);
  expect(logged(p).filter((event) => event.type === "vote-opened")).toHaveLength(1);
});

const endings: [string, (p: Party) => Promise<unknown>][] = [
  ["an owner skip", (p) => skipSong(p.world.deps, p.from(owner.id), cur(p))],
  ["a failure", (p) => reportFailed(p.world.deps, p.player(), cur(p), "broken")],
  ["a natural end", (p) => reportEnded(p.world.deps, p.player(), cur(p))],
];

test.each(endings)("%s cancels the vote and leaves none for the next song", async (_, end) => {
  const p = await listening([ann, ben], "one", "two");
  await open(p, ann);
  await end(p);
  const next = cur(p);
  expect(p.current?.entry.song.title).toBe("two");
  expect(p.world.record(p.room).room.voting.current).toBeNull();
  expect((await viewOf(p, ann)).vote).toBeNull();
  expect((await screenOf(p)).vote).toBeNull();
  expect(await cast(p, ben, "skip")).toEqual(refused("no-vote"));
  await reportStarted(p.world.deps, p.player(), next);
  await p.world.advance(VOTE_LENGTH_MS);
  expect(cur(p)).toBe(next);
  expect(logged(p).filter((event) => event.type === "vote-closed")).toEqual([]);
});

test("a ballot for the last song leaves the vote on the next one alone", async () => {
  const p = await listening([ann, ben, cat, dan], "one", "two");
  const first = cur(p);
  await open(p, ann);
  await reportEnded(p.world.deps, p.player(), first);
  await open(p, ben);
  const before = p.world.record(p.room).room.voting;
  expect(await cast(p, ann, "keep", first)).toEqual(refused("stale-play"));
  expect(p.world.record(p.room).room.voting).toEqual(before);
  expect((await viewOf(p, ann)).vote).toMatchObject({ totals: { skip: 1, keep: 0 }, mine: null });
});

test("a vote that skips on time with nothing waiting stops the speaker", async () => {
  const p = await listening([ann, ben, cat, dan], "one");
  await open(p, ann);
  await cast(p, ben, "skip");
  expect(p.current).not.toBeNull();
  await p.world.advance(VOTE_LENGTH_MS);
  expect(p.current).toBeNull();
  expect(p.world.playback(PLAYER).at(-1)).toMatchObject({ play: null });
});

test("a vote that skips with a song waiting commands the speaker to play it", async () => {
  const p = await listening([ann, ben], "one", "two");
  const first = cur(p);
  await open(p, ann);
  expect(await cast(p, ben, "skip")).toEqual(ok);
  const next = cur(p);
  expect(next).not.toBe(first);
  expect(p.current?.entry.song.title).toBe("two");
  expect(p.world.playback(PLAYER).at(-1)).toMatchObject({ play: { id: next } });
});

test("a vote is open until its deadline, then settles by the wake-up alone", async () => {
  const p = await listening([ann, ben, cat, dan], "one", "two");
  const w = p.world;
  await open(p, ann);
  await cast(p, ben, "skip");
  await w.advance(VOTE_LENGTH_MS - 1);
  expect(await cast(p, cat, "keep")).toEqual(ok);
  expect(p.current?.entry.song.title).toBe("one");
  await w.advance(1);
  expect(w.record(p.room).room.voting.current).toBeNull();
  expect(p.current?.entry.song.title).toBe("two");
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: { id: cur(p) } });
});

test("a member returning to an overdue vote that passes sees the next song at once", async () => {
  const p = await listening([ann, ben, cat, dan], "one", "two");
  const w = p.world;
  await open(p, ann);
  await cast(p, ben, "skip");
  w.open.splice(
    w.open.findIndex((page) => page.person === dan.id),
    1,
  );
  await disconnectMember(w.deps, { room: p.room, person: dan.id, connection: tab(dan) });
  w.now += VOTE_LENGTH_MS;
  expect(await p.openTab(dan)).toMatchObject({
    ok: true,
    view: { current: { song: { title: "two" } }, vote: null },
  });
});

test("the view says how many skip votes are needed, and more when guests arrive", async () => {
  const guests = Array.from({ length: 11 }, (_, index) => ({
    id: personId(`sub-guest-${index}`),
    name: `Guest ${index}`,
    picture: null,
  }));
  const opener = guests[0];
  if (opener === undefined) throw new Error("Need a guest to open the vote");
  const p = await listening(guests.slice(0, 5), "one");
  await open(p, opener);
  expect((await viewOf(p, opener)).vote?.skipsNeeded).toBe(2);
  expect((await screenOf(p)).vote?.skipsNeeded).toBe(2);
  for (const guest of guests.slice(5)) await p.join(guest);
  expect((await viewOf(p, opener)).vote?.skipsNeeded).toBe(3);
  expect((await screenOf(p)).vote?.skipsNeeded).toBe(3);
});

test("the view of a kept song has the totals until the next song", async () => {
  const p = await listening([ann, ben], "one", "two");
  await open(p, ann);
  await p.world.advance(VOTE_LENGTH_MS);
  expect(await viewOf(p, ann)).toMatchObject({
    vote: null,
    kept: { skip: 1, keep: 0 },
    voteBlocked: "already-kept",
  });
  await reportEnded(p.world.deps, p.player(), cur(p));
  expect(p.current?.entry.song.title).toBe("two");
  expect((await viewOf(p, ann)).kept).toBeNull();
});

test("views show the totals, the deadline and only the reader's own choice", async () => {
  const p = await listening([ann, ben, cat, dan], "one");
  p.world.open.push({ id: SCREEN, person: "screen", room: p.room });
  const closesAt = p.world.now + VOTE_LENGTH_MS;
  await open(p, ann);
  p.world.sent.length = 0;
  await cast(p, ben, "keep");
  const totals = { skip: 1, keep: 1 };
  const mine: [Profile, Choice | null][] = [
    [ann, "skip"],
    [ben, "keep"],
    [cat, null],
    [owner, null],
  ];
  for (const [person, choice] of mine) {
    const vote = { closesAt, totals, mine: choice, skipsNeeded: 2 };
    expect(p.world.to(tab(person))).toMatchObject([{ type: "room", view: { vote } }]);
    expect((await viewOf(p, person)).vote).toEqual(vote);
  }
  const screenVote = { closesAt, totals, skipsNeeded: 2 };
  expect(p.world.to(SCREEN)).toMatchObject([{ type: "screen", view: { vote: screenVote } }]);
  expect((await screenOf(p)).vote).toEqual(screenVote);
});

/** Everything that people who did not vote can learn, when `skipper` opens and `keeper` keeps. */
async function witnessed(skipper: Profile, keeper: Profile) {
  const p = await listening([ann, ben, cat, dan], "one");
  p.world.open.push({ id: SCREEN, person: "screen", room: p.room });
  p.world.sent.length = 0;
  await open(p, skipper);
  await cast(p, keeper, "keep");
  await p.world.advance(VOTE_LENGTH_MS);
  const request = { room: p.room, person: cat.id, before: null };
  return {
    live: [tab(cat), tab(dan), tab(owner), SCREEN, PLAYER].map((page) => p.world.to(page)),
    views: [await viewOf(p, cat), await viewOf(p, owner), await screenOf(p)],
    log: await readActivity(p.world.deps, request),
  };
}

test("nobody else can tell who voted which way", async () => {
  const first = await witnessed(ann, ben);
  expect(first).toEqual(await witnessed(ben, ann));
  const newest = first.log.ok ? first.log.lines.slice(0, 2).map((line) => line.event) : [];
  expect(newest).toEqual([
    { type: "vote-closed", result: "keep", totals: { skip: 1, keep: 1 } },
    { type: "vote-opened" },
  ]);
});
