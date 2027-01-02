import {
  evictDurableObject,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { pairingId, playerId, type RoomId } from "@lmq/core/domain/ids.ts";
import { LOG_PAGE_SIZE } from "@lmq/core/domain/limits.ts";
import { CLOSED, KEEP_ALIVE } from "@lmq/protocol/connection.ts";
import { ToPage } from "@lmq/protocol/to-page.ts";
import { ToPlayer } from "@lmq/protocol/to-player.ts";
import { afterEach, expect, test, vi } from "vitest";
import { playerForward } from "../src/player-identity.ts";
import { RegistryObject } from "../src/registry-object.ts";
import { createRoomStorage } from "../src/room-storage.ts";
import { keyedHash } from "../src/session.ts";
import { profile, room, savedRegistry, savedRoom } from "./objects.ts";
import {
  closeSockets,
  connect,
  cookie,
  join,
  listen,
  openPage,
  pageRequest,
  pairSpeaker,
  secret,
  start,
} from "./sockets.ts";

const owner = profile("test-owner");
const guest = profile("test-guest");
const otherGuest = profile("test-guest-2");
const outsider = profile("test-outsider");
const videoId = "A1b2C3d4E_5";
const found = {
  videoId,
  title: "Một bài hát 🎵",
  channel: "Nhạc",
  durationSeconds: 120,
  isLive: false,
};

afterEach(async () => {
  vi.restoreAllMocks();
  await closeSockets();
  await reset();
});

test("a pasted link becomes a playback command", async () => {
  const live = await liveRoom();
  await unload(live.id);
  live.page.socket.send(
    JSON.stringify({ type: "find", command: "ask-1", text: ` https://youtu.be/${videoId} ` }),
  );
  expect(await untilPage(live.page, "answer")).toEqual({
    type: "answer",
    command: "ask-1",
    refused: null,
  });
  expect(await untilPlayer(live.player, "resolve")).toEqual({
    type: "resolve",
    lookup: "ask-1",
    videoId,
  });
  await unload(live.id);

  live.player.socket.send(JSON.stringify({ type: "found", lookup: "ask-1", videos: [found] }));
  expect(await untilPage(live.page, "results")).toEqual({
    type: "results",
    lookup: "ask-1",
    videos: [found],
  });
  await unload(live.id);

  live.page.socket.send(
    JSON.stringify({ type: "add-song", command: "add-1", lookup: "ask-1", videoId }),
  );
  expect(await untilPage(live.page, "answer")).toEqual({
    type: "answer",
    command: "add-1",
    refused: null,
  });
  expect(await untilPlayer(live.player, "playback")).toMatchObject({
    type: "playback",
    play: { videoId },
  });
});

test("a disconnect lost while unloaded is noticed at the next event", async () => {
  const live = await liveRoom();
  await evictDurableObject(room(live.id), { webSockets: "close" });
  const lost = (await savedRoom(live.id)).record;
  expect(lost?.player).not.toBeNull();
  expect(here(lost, owner.id)).toBe(true);
  expect(here(lost, guest.id)).toBe(true);

  const again = await openPage(live.id, owner);
  const view = await welcomeAndRoom(again);
  expect(view.view.isSpeakerOnline).toBe(false);
  const after = (await savedRoom(live.id)).record;
  expect(after?.player).toBeNull();
  expect(here(after, guest.id)).toBe(false);
});

test("a room that ends before the player's hello still sends the player away", async () => {
  const { player: waiting } = await pairSpeaker(owner);
  const id = await start(owner);
  expect(await waiting.next()).toEqual({ type: "reconnect" });
  await waiting.close();
  const player = await connect(secret(1));
  expect(await player.next()).toEqual({ type: "in-room", room: id });
  await room(id).end({ id, turn: 1 });
  expect(await player.next()).toEqual({ type: "room-ended" });
  expect(await player.closed).toBe(CLOSED.roomEnded);
});

test("a player with a former pairing is refused at hello and can report nothing", async () => {
  const live = await liveRoom();
  const before = (await savedRoom(live.id)).record;
  const id = (await savedRegistry()).record.registry.pairings.paired[0]?.playerId;
  if (id === undefined) throw new Error("No paired player");
  const stranger = listen(
    await room(live.id).fetch(
      playerForward(`${env.PUBLIC_URL}/api/player`, playerId(id), pairingId("former-pairing")),
    ),
    ToPlayer,
  );
  expect(await stranger.next()).toEqual({ type: "in-room", room: live.id });
  stranger.socket.send(JSON.stringify({ type: "hello", held: null }));
  expect(await stranger.closed).toBe(CLOSED.notAMember);
  expect((await savedRoom(live.id)).record).toEqual(before);
});

test("a page connecting during another event never sees an older view last", {
  timeout: 30_000,
}, async () => {
  const live = await liveRoom({ guests: false });
  const code = (await savedRoom(live.id)).record?.room.code ?? "";
  const guests = await Promise.all(
    Array.from({ length: 10 }, async (_, index) => {
      const person = profile(`guest-${index}`);
      await join(person, code);
      return { person, page: await openPage(live.id, person).then(welcomeThen) };
    }),
  );
  // Five rounds. In each, ten people add a song at the same moment as ten more pages connect.
  for (let round = 0; round < 5; round++) {
    for (const [index, { page }] of guests.entries()) {
      await findSong(live, page, videoOf(round * 10 + index), `r${round}-${index}`);
    }
    const all = (round + 1) * 10;
    const watching = [live.page, ...guests.map(({ page }) => page)].map((page) =>
      countsUntil(page, all),
    );
    const connecting = guests.map(async ({ person, page }, index) => {
      const opening = openPage(live.id, person);
      sendAdd(page, videoOf(round * 10 + index), `r${round}-${index}`);
      const opened = await opening;
      const counts = await countsUntil(opened, all);
      await opened.close();
      return counts;
    });
    for (const counts of await Promise.all([...watching, ...connecting])) {
      expect(counts).toEqual(counts.toSorted((x, y) => x - y));
    }
  }
});

test("two tabs keep a person here until both close", async () => {
  const live = await liveRoom();
  const second = await openPage(live.id, guest);
  await welcomeAndRoom(second);
  if (live.guestPage === null) throw new Error("No guest page");
  await live.guestPage.close();
  expect(here((await savedRoom(live.id)).record, guest.id)).toBe(true);
  await second.close();
  expect(here((await savedRoom(live.id)).record, guest.id)).toBe(false);
});

test("an outsider and another room's member are refused", async () => {
  const live = await liveRoom();
  const outsiderPage = await openPage(live.id, outsider);
  expect(await outsiderPage.closed).toBe(CLOSED.notAMember);

  const otherOwner = profile("other-owner");
  const { player: otherWaiting } = await pairSpeaker(otherOwner, secret(2));
  const otherId = await start(otherOwner);
  expect(await otherWaiting.next()).toEqual({ type: "reconnect" });
  const otherMember = await openPage(live.id, otherOwner);
  expect(await otherMember.closed).toBe(CLOSED.notAMember);
  expect(otherId).not.toBe(live.id);
});

test("a message after the session expired changes nothing and closes the page", async () => {
  const live = await liveRoom({ pages: false });
  const expiresAt = Date.now() + 1_500;
  const page = listen(
    await pageRequest(live.id, owner, { Cookie: await cookie(owner, expiresAt) }),
    ToPage,
  );
  await welcomeAndRoom(page);
  const before = (await savedRoom(live.id)).record;
  await waitUntil(expiresAt);
  page.socket.send(JSON.stringify({ type: "end-room", command: "end-late" }));
  expect(await page.closed).toBe(CLOSED.sessionOver);
  expect((await savedRoom(live.id)).record).toEqual(before);
});

test("a page is told nothing more once its session expired, also when it only listens", async () => {
  const live = await liveRoom({ pages: false });
  const code = (await savedRoom(live.id)).record?.room.code ?? "";
  await join(guest, code);
  const expiresAt = Date.now() + 1_500;
  const page = await openPage(live.id, guest, { Cookie: await cookie(guest, expiresAt) });
  await welcomeAndRoom(page);
  expect(await page.next()).toMatchObject({ type: "activity" });
  await waitUntil(expiresAt);
  // Someone joining is news for every page in the room.
  await join(otherGuest, code);
  expect(await Promise.race([page.closed, page.next()])).toBe(CLOSED.sessionOver);
});

test("ending a room tells pages and player, then leaves no storage", async () => {
  const live = await liveRoom();
  live.page.socket.send(JSON.stringify({ type: "end-room", command: "end-1" }));
  expect(await lastPageMessage(live.page)).toEqual({ type: "room-ended" });
  expect(await live.page.closed).toBe(CLOSED.roomEnded);
  expect(await untilPlayer(live.player, "room-ended")).toEqual({ type: "room-ended" });
  expect(await live.player.closed).toBe(CLOSED.roomEnded);
  if (live.guestPage !== null) expect(await live.guestPage.closed).toBe(CLOSED.roomEnded);
  await expectGone(live.id);

  const again = await liveRoom({ paired: true });
  vi.spyOn(RegistryObject.prototype, "releasePlace").mockRejectedValue(
    new Error("Registry unavailable"),
  );
  again.page.socket.send(JSON.stringify({ type: "end-room", command: "end-2" }));
  expect(await lastPageMessage(again.page)).toEqual({ type: "room-ended" });
  expect(await again.page.closed).toBe(CLOSED.roomEnded);
  const closing = await savedRoom(again.id);
  expect(closing.record?.isClosing).toBe(true);
  expect(closing.alarm).not.toBeNull();
  vi.restoreAllMocks();
  if ((await savedRoom(again.id)).record !== null) {
    expect(await runDurableObjectAlarm(room(again.id))).toBe(true);
  }
  await expectGone(again.id);
});

test("a report repeated after a lost answer is received again and changes nothing", async () => {
  const live = await liveRoom();
  const play = await startSong(live);
  live.player.socket.send(JSON.stringify({ type: "started", report: 1, play }));
  expect(await untilPlayer(live.player, "received")).toEqual({ type: "received", report: 1 });
  const started = (await savedRoom(live.id)).record;
  expect(started?.room.playback.current?.hasStarted).toBe(true);
  live.player.socket.send(JSON.stringify({ type: "started", report: 1, play }));
  expect(await untilPlayer(live.player, "received")).toEqual({ type: "received", report: 1 });
  expect((await savedRoom(live.id)).record?.room.playback.current).toEqual(
    started?.room.playback.current,
  );
});

test("a name with Vietnamese letters and an emoji arrives unchanged", async () => {
  const named = { ...guest, name: "Nguyễn Ánh 🎵" };
  const live = await liveRoom({ guests: false });
  await join(named, (await savedRoom(live.id)).record?.room.code ?? "");
  const guestPage = await openPage(live.id, named);
  await welcomeAndRoom(guestPage);
  await addSong(live, guestPage, videoId, "name");
  const view = await untilPage(live.page, "room");
  if (view?.type !== "room") throw new Error("No room view");
  const song = view.view.current ?? view.view.waiting[0];
  expect(song?.addedBy).toBe("Nguyễn Ánh 🎵");
});

test("welcome comes first even while another event is telling everyone", async () => {
  const live = await liveRoom();
  await findSong(live, live.page, videoId, "early");
  const sign = crypto.subtle.sign.bind(crypto.subtle);
  let isSlow = false;
  vi.spyOn(crypto.subtle, "sign").mockImplementation(async (...args) => {
    const signed = await sign(...args);
    if (isSlow) await new Promise((resolve) => setTimeout(resolve, 50));
    return signed;
  });
  const headers = { Cookie: await cookie(guest) };
  isSlow = true;
  const opening = pageRequest(live.id, null, headers);
  await new Promise((resolve) => setTimeout(resolve, 20));
  sendAdd(live.page, videoId, "early");
  const page = listen(await opening, ToPage);
  expect((await page.next())?.type).toBe("welcome");
});

test("a message that cannot be saved is not answered and closes the connection", async () => {
  const live = await liveRoom();
  await runInDurableObject(room(live.id), (_object, { storage }) => {
    vi.spyOn(storage, "transactionSync").mockImplementation(() => {
      throw new Error("Storage unavailable");
    });
  });
  live.page.socket.send(JSON.stringify({ type: "end-room", command: "end-1" }));
  expect(await live.page.closed).toBe(1011);
  vi.restoreAllMocks();
  const again = await openPage(live.id, owner);
  expect((await welcomeAndRoom(again)).view.isSpeakerOnline).toBe(true);
});

test("messages sent just after a refused one are ignored", async () => {
  const live = await liveRoom();
  live.page.socket.send("{");
  live.page.socket.send(JSON.stringify({ type: "end-room", command: "end-1" }));
  expect(await live.page.closed).toBe(CLOSED.badMessage);
  expect((await savedRoom(live.id)).record?.isClosing).toBe(false);
});

test("welcome carries the cloud's time", async () => {
  const live = await liveRoom({ guests: false });
  const before = Date.now();
  const page = await openPage(live.id, owner);
  const welcome = await page.next();
  const after = Date.now();
  expect(welcome).toMatchObject({ type: "welcome" });
  if (welcome?.type !== "welcome") throw new Error("No welcome");
  expect(welcome.now).toBeGreaterThanOrEqual(before);
  expect(welcome.now).toBeLessThanOrEqual(after);
});

test("a page connection needs a session, our Origin and ignores a client's x-verified", async () => {
  const live = await liveRoom();
  expect((await pageRequest(live.id, null)).status).toBe(401);
  expect((await pageRequest(live.id, owner, { Origin: "https://evil.example" })).status).toBe(403);
  const page = await openPage(live.id, owner, { "x-verified": "bogus" });
  expect(await page.next()).toMatchObject({
    type: "welcome",
    who: await keyedHash("who", owner.id, env.SESSION_KEY),
  });
});

test("keep-alive is answered without a room event", async () => {
  const live = await liveRoom();
  live.page.socket.send(KEEP_ALIVE.ask);
  expect(await untilRaw(live.page, KEEP_ALIVE.answer)).toBe(KEEP_ALIVE.answer);
  live.player.socket.send(KEEP_ALIVE.ask);
  expect(await untilRaw(live.player, KEEP_ALIVE.answer)).toBe(KEEP_ALIVE.answer);
});

test("find with words reaches the player as search and its results reach the page", async () => {
  const live = await liveRoom();
  live.page.socket.send(JSON.stringify({ type: "find", command: "words-1", text: "sơn tùng" }));
  expect(await untilPage(live.page, "answer")).toEqual({
    type: "answer",
    command: "words-1",
    refused: null,
  });
  expect(await untilPlayer(live.player, "search")).toEqual({
    type: "search",
    lookup: "words-1",
    text: "sơn tùng",
  });
  live.player.socket.send(JSON.stringify({ type: "found", lookup: "words-1", videos: [found] }));
  expect(await untilPage(live.page, "results")).toEqual({
    type: "results",
    lookup: "words-1",
    videos: [found],
  });
});

test("text that is only spaces is answered as try-again", async () => {
  const live = await liveRoom();
  live.page.socket.send(JSON.stringify({ type: "find", command: "empty-1", text: " \n " }));
  expect(await untilPage(live.page, "answer")).toEqual({
    type: "answer",
    command: "empty-1",
    refused: "try-again",
  });
});

test("the owner moves and removes a waiting song, and every page sees the new order", async () => {
  const live = await liveRoom();
  if (live.guestPage === null) throw new Error("No guest page");
  await addSong(live, live.page, videoOf(0), "play");
  await addSong(live, live.page, videoOf(1), "one");
  await addSong(live, live.page, videoOf(2), "two");
  await addSong(live, live.page, videoOf(3), "three");
  const before = await waitingOf(live.guestPage, 3);
  const first = before[0];
  const second = before[1];
  const third = before[2];
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error("Need three waiting songs");
  }

  live.page.socket.send(
    JSON.stringify({ type: "move-song", command: "move-1", entry: third.entry, toIndex: 0 }),
  );
  // The view is sent before the answer, so it is read first.
  expect(titlesOf(await waitingOf(live.page, 3))).toEqual([
    third.song.title,
    first.song.title,
    second.song.title,
  ]);
  expect(await untilPage(live.page, "answer")).toEqual({
    type: "answer",
    command: "move-1",
    refused: null,
  });
  expect(titlesOf(await waitingOf(live.guestPage, 3))).toEqual([
    third.song.title,
    first.song.title,
    second.song.title,
  ]);

  // After the move the second waiting song is the one that was first.
  live.page.socket.send(
    JSON.stringify({ type: "remove-song", command: "remove-1", entry: first.entry }),
  );
  expect(titlesOf(await waitingOf(live.page, 2))).toEqual([third.song.title, second.song.title]);
  expect(await untilPage(live.page, "answer")).toEqual({
    type: "answer",
    command: "remove-1",
    refused: null,
  });
  expect(titlesOf(await waitingOf(live.guestPage, 2))).toEqual([
    third.song.title,
    second.song.title,
  ]);
});

test("a guest's request to remove someone else's song is refused", async () => {
  const live = await liveRoom();
  if (live.guestPage === null) throw new Error("No guest page");
  await addSong(live, live.page, videoOf(0), "play");
  await addSong(live, live.page, videoOf(1), "wait");
  const waiting = await waitingOf(live.guestPage, 1);
  const song = waiting[0];
  if (song === undefined) throw new Error("No waiting song");
  live.guestPage.socket.send(
    JSON.stringify({ type: "remove-song", command: "guest-remove", entry: song.entry }),
  );
  expect(await untilPage(live.guestPage, "answer")).toEqual({
    type: "answer",
    command: "guest-remove",
    refused: "forbidden",
  });
  expect(
    (await savedRoom(live.id)).record?.room.playback.queue.entries.map((entry) => entry.song.title),
  ).toEqual([song.song.title]);
});

test("a song that has started can no longer be removed", async () => {
  const live = await liveRoom();
  await addSong(live, live.page, videoId, "play");
  const current = (await savedRoom(live.id)).record?.room.playback.current;
  if (current === null || current === undefined) throw new Error("Nothing playing");
  live.page.socket.send(
    JSON.stringify({ type: "remove-song", command: "late-remove", entry: current.entry.id }),
  );
  expect(await untilPage(live.page, "answer")).toEqual({
    type: "answer",
    command: "late-remove",
    refused: "not-waiting",
  });
  expect((await savedRoom(live.id)).record?.room.playback.current?.entry.id).toBe(current.entry.id);
});

test("the owner pauses, resumes, sets the volume and skips, and the player is told each time", async () => {
  const live = await liveRoom();
  await addSong(live, live.page, videoOf(0), "one");
  const first = await startSongPlay(live);
  await addSong(live, live.page, videoOf(1), "two");
  const next = (await savedRoom(live.id)).record?.room.playback.queue.entries[0];
  if (next === undefined) throw new Error("No waiting song");

  live.page.socket.send(JSON.stringify({ type: "pause-room", command: "pause-1", play: first }));
  expect(await answerOf(live.page, "pause-1")).toEqual({
    type: "answer",
    command: "pause-1",
    refused: null,
  });
  expect(await untilPlayer(live.player, "playback")).toMatchObject({
    type: "playback",
    play: { id: first },
    isPaused: true,
  });

  live.page.socket.send(JSON.stringify({ type: "resume-room", command: "resume-1", play: first }));
  expect(await answerOf(live.page, "resume-1")).toEqual({
    type: "answer",
    command: "resume-1",
    refused: null,
  });
  expect(await untilPlayer(live.player, "playback")).toMatchObject({
    type: "playback",
    play: { id: first },
    isPaused: false,
  });

  live.page.socket.send(JSON.stringify({ type: "set-volume", command: "volume-1", percent: 40 }));
  expect(await answerOf(live.page, "volume-1")).toEqual({
    type: "answer",
    command: "volume-1",
    refused: null,
  });
  expect(await untilPlayer(live.player, "playback")).toMatchObject({
    type: "playback",
    volume: 40,
  });

  live.page.socket.send(JSON.stringify({ type: "skip-song", command: "skip-1", play: first }));
  expect(await answerOf(live.page, "skip-1")).toEqual({
    type: "answer",
    command: "skip-1",
    refused: null,
  });
  expect(await untilPlayer(live.player, "playback")).toMatchObject({
    type: "playback",
    play: { videoId: videoOf(1) },
  });
  expect((await savedRoom(live.id)).record?.room.playback.current?.entry.id).toBe(next.id);
});

test("a guest opens a vote, a second guest joins it, and the song is skipped at once", async () => {
  const live = await liveRoom();
  if (live.guestPage === null) throw new Error("No guest page");
  const code = (await savedRoom(live.id)).record?.room.code ?? "";
  await join(otherGuest, code);
  const otherPage = await openPage(live.id, otherGuest).then(welcomeThen);
  await addSong(live, live.page, videoOf(0), "one");
  const first = await startSongPlay(live);
  await addSong(live, live.page, videoOf(1), "two");

  live.guestPage.socket.send(JSON.stringify({ type: "open-vote", command: "vote-1", play: first }));
  expect(await answerOf(live.guestPage, "vote-1")).toEqual({
    type: "answer",
    command: "vote-1",
    refused: null,
  });
  otherPage.socket.send(
    JSON.stringify({ type: "cast-vote", command: "vote-2", play: first, choice: "skip" }),
  );
  // The view is sent before the answer, so it is read first.
  for (const page of [live.page, live.guestPage, otherPage]) {
    const view = await roomWhere(page, (each) => each.current?.song.videoId === videoOf(1));
    expect(view.vote).toBeNull();
    expect(view.current?.song.videoId).toBe(videoOf(1));
  }
  expect(await answerOf(otherPage, "vote-2")).toEqual({
    type: "answer",
    command: "vote-2",
    refused: null,
  });
});

test("a vote that nobody joins ends by the room's own alarm, and pages see the song was kept", async () => {
  const live = await liveRoom();
  if (live.guestPage === null) throw new Error("No guest page");
  const code = (await savedRoom(live.id)).record?.room.code ?? "";
  await join(otherGuest, code);
  await openPage(live.id, otherGuest).then(welcomeThen);
  await addSong(live, live.page, videoOf(0), "one");
  const first = await startSongPlay(live);

  live.guestPage.socket.send(JSON.stringify({ type: "open-vote", command: "vote-1", play: first }));
  expect(await answerOf(live.guestPage, "vote-1")).toEqual({
    type: "answer",
    command: "vote-1",
    refused: null,
  });
  await closeVoteNow(live.id);
  expect(await runDurableObjectAlarm(room(live.id))).toBe(true);

  for (const page of [live.page, live.guestPage]) {
    const view = await roomWhere(
      page,
      (each) => each.vote === null && each.kept !== null && each.current?.play === first,
    );
    expect(view.kept).toEqual({ skip: 1, keep: 0 });
  }
});

test("the owner switches the auto queue, every page sees it, and a guest is refused", async () => {
  const live = await liveRoom();
  if (live.guestPage === null) throw new Error("No guest page");

  live.page.socket.send(
    JSON.stringify({ type: "switch-auto-queue", command: "auto-off", isOn: false }),
  );
  expect((await roomWhere(live.page, (view) => view.isAutoQueueOn === false)).afterQueue).toBe(
    "stops",
  );
  expect((await roomWhere(live.guestPage, (view) => view.isAutoQueueOn === false)).afterQueue).toBe(
    "stops",
  );
  expect(await answerOf(live.page, "auto-off")).toEqual({
    type: "answer",
    command: "auto-off",
    refused: null,
  });

  live.guestPage.socket.send(
    JSON.stringify({ type: "switch-auto-queue", command: "guest-auto", isOn: true }),
  );
  expect(await answerOf(live.guestPage, "guest-auto")).toEqual({
    type: "answer",
    command: "guest-auto",
    refused: "forbidden",
  });
  expect((await savedRoom(live.id)).record?.room.autoQueue.isEnabled).toBe(false);

  live.page.socket.send(
    JSON.stringify({ type: "switch-auto-queue", command: "auto-on", isOn: true }),
  );
  expect((await roomWhere(live.page, (view) => view.isAutoQueueOn === true)).afterQueue).not.toBe(
    "stops",
  );
  expect(
    (await roomWhere(live.guestPage, (view) => view.isAutoQueueOn === true)).isAutoQueueOn,
  ).toBe(true);
  expect(await answerOf(live.page, "auto-on")).toEqual({
    type: "answer",
    command: "auto-on",
    refused: null,
  });
});

test("a guest is refused the owner's controls, and the owner a vote", async () => {
  const live = await liveRoom();
  if (live.guestPage === null) throw new Error("No guest page");
  const code = (await savedRoom(live.id)).record?.room.code ?? "";
  await join(otherGuest, code);
  await openPage(live.id, otherGuest).then(welcomeThen);
  await addSong(live, live.page, videoOf(0), "one");
  const first = await startSongPlay(live);
  const before = (await savedRoom(live.id)).record?.room;

  const refused = [
    [live.guestPage, { type: "skip-song", command: "guest-skip", play: first }],
    [live.guestPage, { type: "pause-room", command: "guest-pause", play: first }],
    [live.guestPage, { type: "resume-room", command: "guest-resume", play: first }],
    [live.guestPage, { type: "set-volume", command: "guest-volume", percent: 40 }],
    [live.page, { type: "open-vote", command: "owner-vote", play: first }],
    [live.page, { type: "cast-vote", command: "owner-cast", play: first, choice: "skip" }],
  ] as const;
  for (const [page, message] of refused) {
    page.socket.send(JSON.stringify(message));
    expect(await answerOf(page, message.command)).toEqual({
      type: "answer",
      command: message.command,
      refused: "forbidden",
    });
  }

  const after = (await savedRoom(live.id)).record?.room;
  expect(after?.playback).toEqual(before?.playback);
  expect(after?.voting).toEqual(before?.voting);
  expect(after?.volume).toBe(before?.volume);
});

test("a skip for the song before changes nothing", async () => {
  const live = await liveRoom();
  await addSong(live, live.page, videoOf(0), "one");
  const first = await startSongPlay(live);
  await addSong(live, live.page, videoOf(1), "two");
  live.page.socket.send(JSON.stringify({ type: "skip-song", command: "skip-1", play: first }));
  expect(await answerOf(live.page, "skip-1")).toEqual({
    type: "answer",
    command: "skip-1",
    refused: null,
  });
  const next = (await savedRoom(live.id)).record?.room.playback.current?.id;
  live.page.socket.send(JSON.stringify({ type: "skip-song", command: "skip-late", play: first }));
  expect(await answerOf(live.page, "skip-late")).toEqual({
    type: "answer",
    command: "skip-late",
    refused: "stale-play",
  });
  expect((await savedRoom(live.id)).record?.room.playback.current?.id).toBe(next);
});

test("a page gets the newest 50 lines when it opens, and older ones on request", async () => {
  const live = await liveRoom();
  await fillLog(live, LOG_PAGE_SIZE + 1);
  const page = await openPage(live.id, owner);
  expect(await page.next()).toMatchObject({ type: "welcome" });
  const opened = await openingLog(page);
  expect(opened.roomFirst).toBe(true);
  expect(opened.activity).toMatchObject({ type: "activity", before: null, hasOlder: true });
  expect(opened.activity.lines).toHaveLength(LOG_PAGE_SIZE);
  expect(opened.activity.lines.map((line) => line.cursor)).toEqual(
    opened.activity.lines.map((line) => line.cursor).toSorted((a, b) => b - a),
  );
  const oldest = opened.activity.lines.at(-1)?.cursor;
  if (oldest === undefined) throw new Error("No oldest line");
  const before = (await savedRoom(live.id)).record;
  expect(await page.next()).toMatchObject({ type: "results" }); // the end of the opening
  page.socket.send(JSON.stringify({ type: "read-activity", command: "older-1", before: oldest }));
  // A second read ends what the first was told. Nothing may stand before, between or after them.
  page.socket.send(JSON.stringify({ type: "read-activity", command: "older-2", before: 1 }));
  const older = await page.next();
  expect(await page.next()).toMatchObject({ type: "activity", before: 1, lines: [] });
  expect(older).toMatchObject({ type: "activity", before: oldest, hasOlder: false });
  if (older?.type !== "activity") throw new Error("No older activity");
  expect(older.lines.length).toBeGreaterThan(0);
  expect(older.lines.every((line) => line.cursor < oldest)).toBe(true);
  expect(await savedRoom(live.id)).toMatchObject({ record: before });
  page.socket.send(JSON.stringify({ type: "set-volume", command: "older-1", percent: 40 }));
  expect(await untilPage(page, "answer")).toEqual({
    type: "answer",
    command: "older-1",
    refused: null,
  });
  expect((await savedRoom(live.id)).record?.room.volume).toBe(40);
});

test("a line is told live to every page, without account IDs", async () => {
  const namedOwner = { ...owner, name: "Olga" };
  const namedGuest = { ...guest, name: "Ann" };
  const { player: waiting } = await pairSpeaker(namedOwner);
  const id = await start(namedOwner);
  expect(await waiting.next()).toEqual({ type: "reconnect" });
  await waiting.close();
  const player = await connect(secret(1));
  expect(await player.next()).toEqual({ type: "in-room", room: id });
  player.socket.send(JSON.stringify({ type: "hello", held: null }));
  await join(namedGuest, (await savedRoom(id)).record?.room.code ?? "");
  const page = await openPage(id, namedOwner);
  await welcomeAndRoom(page);
  const guestPage = await openPage(id, namedGuest);
  await welcomeAndRoom(guestPage);
  page.socket.send(JSON.stringify({ type: "switch-auto-queue", command: "live-2", isOn: false }));
  const ownerLine = await untilPage(page, "log");
  const guestLine = await untilPage(guestPage, "log");
  expect(ownerLine).toMatchObject({
    type: "log",
    lines: [{ event: { type: "auto-queue-switched", enabled: false, by: "Olga", isMine: true } }],
  });
  expect(guestLine).toMatchObject({
    type: "log",
    lines: [{ event: { type: "auto-queue-switched", enabled: false, by: "Olga", isMine: false } }],
  });
  for (const account of [owner.id, guest.id]) {
    expect(JSON.stringify([ownerLine, guestLine])).not.toContain(account);
  }
});

test("a page that was away gets the newest lines again", async () => {
  const live = await liveRoom();
  if (live.guestPage === null) throw new Error("No guest page");
  await live.guestPage.close();
  live.page.socket.send(
    JSON.stringify({ type: "switch-auto-queue", command: "away-1", isOn: false }),
  );
  expect(await answerOf(live.page, "away-1")).toMatchObject({ refused: null });
  const again = await openPage(live.id, guest);
  expect(await again.next()).toMatchObject({ type: "welcome" });
  const opened = await openingLog(again);
  expect(opened.activity.before).toBeNull();
  expect(opened.activity.lines[0]?.event).toMatchObject({
    type: "auto-queue-switched",
    enabled: false,
  });
});

test("who is not a member cannot read the log", async () => {
  const live = await liveRoom();
  const outsiderPage = await openPage(live.id, outsider);
  expect(await outsiderPage.next()).toMatchObject({ type: "welcome" });
  expect(await outsiderPage.closed).toBe(CLOSED.notAMember);
  expect(outsiderPage.queued().join("")).not.toContain("activity");
  expect(outsiderPage.queued().join("")).not.toContain('"log"');

  const otherOwner = profile("other-owner");
  await pairSpeaker(otherOwner, secret(2));
  await start(otherOwner);
  const otherMember = await openPage(live.id, otherOwner);
  expect(await otherMember.next()).toMatchObject({ type: "welcome" });
  expect(await otherMember.closed).toBe(CLOSED.notAMember);
  expect(otherMember.queued().join("")).not.toContain("activity");
});

test("a refused link is answered without asking the player", async () => {
  const live = await liveRoom();
  live.page.socket.send(
    JSON.stringify({
      type: "find",
      command: "bad-1",
      text: `https://www.youtube.com/shorts/${videoId}`,
    }),
  );
  expect(await untilPage(live.page, "answer")).toEqual({
    type: "answer",
    command: "bad-1",
    refused: "not-a-video-link",
  });
});

type Live = {
  id: RoomId;
  player: Player;
  page: Page;
  guestPage: Page | null;
};

type Page = Awaited<ReturnType<typeof openPage>>;
type Player = Awaited<ReturnType<typeof connect>>;

async function liveRoom(
  options: { guests?: boolean; pages?: boolean; paired?: boolean } = {},
): Promise<Live> {
  let waiting: Player | undefined;
  if (options.paired !== true) {
    waiting = (await pairSpeaker(owner)).player;
  } else {
    waiting = await connect(secret(1));
    expect(await waiting.next()).toEqual({ type: "waiting" });
  }
  const id = await start(owner);
  expect(await waiting.next()).toEqual({ type: "reconnect" });
  await waiting.close();
  const player = await connect(secret(1));
  expect(await player.next()).toEqual({ type: "in-room", room: id });
  player.socket.send(JSON.stringify({ type: "hello", held: null }));
  answerMixes(player);
  if (options.pages === false) {
    return { id, player, page: await openPage(id, owner).then(welcomeThen), guestPage: null };
  }
  if (options.guests !== false) {
    await join(guest, (await savedRoom(id)).record?.room.code ?? "");
  }
  const page = await openPage(id, owner);
  await welcomeAndRoom(page);
  const guestPage = options.guests === false ? null : await openPage(id, guest).then(welcomeThen);
  return { id, player, page, guestPage };
}

async function welcomeThen(page: Page) {
  await welcomeAndRoom(page);
  return page;
}

function answerMixes(player: Player) {
  player.socket.addEventListener("message", ({ data }: MessageEvent) => {
    if (typeof data !== "string") return;
    if (data === KEEP_ALIVE.answer) return;
    const message: unknown = JSON.parse(data);
    if (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "find-mix" &&
      "lookup" in message
    ) {
      player.socket.send(JSON.stringify({ type: "found", lookup: message.lookup, videos: null }));
    }
  });
}

async function unload(id: RoomId) {
  await evictDurableObject(room(id));
}

async function welcomeAndRoom(page: Page) {
  expect(await page.next()).toMatchObject({ type: "welcome" });
  const view = await untilPage(page, "room");
  if (view?.type !== "room") throw new Error("No room view");
  return view;
}

async function openingLog(page: Page) {
  let roomFirst = false;
  for (;;) {
    const message = await page.next();
    if (message?.type === "log") continue;
    if (message?.type === "room") {
      roomFirst = true;
      continue;
    }
    if (message?.type === "activity") return { roomFirst, activity: message };
    throw new Error(`Unexpected ${message?.type ?? "message"} while opening`);
  }
}

async function fillLog(live: Live, least: number) {
  await addSong(live, live.page, videoOf(0), "fill");
  const play = await startSongPlay(live);
  let n = 0;
  while ((await savedRoom(live.id)).log.length < least) {
    const command = `fill-${n}`;
    const type = n % 2 === 0 ? "pause-room" : "resume-room";
    live.page.socket.send(JSON.stringify({ type, command, play }));
    expect(await answerOf(live.page, command)).toMatchObject({ refused: null });
    n += 1;
  }
}

async function untilPage(page: Page, type: string) {
  for (;;) {
    const message = await page.next();
    if (message?.type === type) return message;
  }
}

async function answerOf(page: Page, command: string) {
  for (;;) {
    const message = await untilPage(page, "answer");
    if (message?.type === "answer" && message.command === command) return message;
  }
}

async function untilPlayer(player: Player, type: string) {
  for (;;) {
    const message = await player.next();
    if (message?.type === type) return message;
  }
}

function songCount(view: { waiting: readonly unknown[]; current: unknown }) {
  return view.waiting.length + (view.current === null ? 0 : 1);
}

async function waitingOf(page: Page, count: number) {
  for (;;) {
    const message = await untilPage(page, "room");
    if (message?.type === "room" && message.view.waiting.length === count) {
      return message.view.waiting;
    }
  }
}

function titlesOf(waiting: readonly { song: { title: string } }[]) {
  return waiting.map((song) => song.song.title);
}

/** The number of songs in each view this page gets, up to the first with this many. */
async function countsUntil(page: Page, songs: number): Promise<number[]> {
  const counts: number[] = [];
  while (counts.at(-1) !== songs) {
    const message = await untilPage(page, "room");
    if (message?.type === "room") counts.push(songCount(message.view));
  }
  return counts;
}

function videoOf(index: number) {
  return `v${String(index).padStart(10, "0")}`;
}

async function addSong(live: Live, page: Page, id: string, command: string) {
  await findSong(live, page, id, command);
  sendAdd(page, id, command);
  expect(await untilPage(page, "answer")).toMatchObject({ refused: null });
}

async function findSong(live: Live, page: Page, id: string, command: string) {
  const link = `https://youtu.be/${id}`;
  page.socket.send(JSON.stringify({ type: "find", command: `${command}-ask`, text: link }));
  const resolve = await untilPlayer(live.player, "resolve");
  if (resolve?.type !== "resolve") throw new Error("No resolve");
  const { lookup } = resolve;
  const video = { videoId: id, title: id, channel: "C", durationSeconds: 90, isLive: false };
  live.player.socket.send(JSON.stringify({ type: "found", lookup, videos: [video] }));
  expect(await untilPage(page, "results")).toMatchObject({ lookup, videos: [{ videoId: id }] });
}

function sendAdd(page: Page, id: string, command: string) {
  const lookup = `${command}-ask`;
  page.socket.send(
    JSON.stringify({ type: "add-song", command: `${command}-add`, lookup, videoId: id }),
  );
}

async function startSong(live: Live) {
  await addSong(live, live.page, videoId, "play");
  return startSongPlay(live);
}

async function startSongPlay(live: Live) {
  const playback = await untilPlayer(live.player, "playback");
  if (playback?.type !== "playback" || playback.play === null) throw new Error("No play");
  return playback.play.id;
}

async function roomWhere(
  page: Page,
  match: (
    view: Extract<Awaited<ReturnType<typeof untilPage>>, { type: "room" }>["view"],
  ) => boolean,
) {
  for (;;) {
    const message = await untilPage(page, "room");
    if (message?.type === "room" && match(message.view)) return message.view;
  }
}

async function lastPageMessage(page: Page) {
  let last = await page.next();
  for (;;) {
    const next = await Promise.race([page.next().catch(() => null), page.closed.then(() => null)]);
    if (next === null) return last;
    last = next;
  }
}

function here(
  record: { room: { members: { members: readonly { id: string; isHere: boolean }[] } } } | null,
  person: string,
) {
  return record?.room.members.members.find((member) => member.id === person)?.isHere;
}

/** Moves the saved vote's end to now, then unloads the room so that it reads it. */
async function closeVoteNow(id: RoomId) {
  await runInDurableObject(room(id), (_object, { storage }) => {
    const record = createRoomStorage(storage).load();
    const vote = record?.room.voting.current;
    if (!record || !vote) throw new Error("No vote to close");
    const voting = { ...record.room.voting, current: { ...vote, closesAt: Date.now() } };
    storage.sql.exec(
      "INSERT OR REPLACE INTO room (one, record) VALUES (1, ?)",
      JSON.stringify({ ...record, room: { ...record.room, voting } }),
    );
  });
  await unload(id);
}

async function waitUntil(at: number) {
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, at - Date.now() + 20)));
}

async function expectGone(id: RoomId) {
  for (let i = 0; i < 50; i++) {
    const saved = await savedRoom(id);
    if (saved.record === null) {
      expect(saved).toEqual({ record: null, log: [], alarm: null });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  expect(await savedRoom(id)).toEqual({ record: null, log: [], alarm: null });
}

async function untilRaw(socket: Page | Player, text: string) {
  for (;;) {
    const raw = await socket.raw();
    if (raw === text) return raw;
  }
}
