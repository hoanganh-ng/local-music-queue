import { expect, test } from "vitest";
import { elapsedSeconds } from "../src/progress.ts";
import { RoomConnection } from "../src/room-connection.ts";
import { Clock } from "./clock.ts";
import { play, roomView, StandInSocket, sleepingView, until, video } from "./stand-ins.ts";

const LINK = "https://youtu.be/A1b2C3d4E_5";

function open(options: { signedOut?: () => boolean } = {}) {
  const clock = new Clock();
  const sockets: StandInSocket[] = [];
  let checks = 0;
  const connection = new RoomConnection({
    openSocket: (deliberate, events) => {
      const socket = new StandInSocket(deliberate, events);
      sockets.push(socket);
      return socket;
    },
    isSignedOut: async () => {
      checks++;
      return options.signedOut?.() ?? false;
    },
    later: clock.later,
    now: clock.now,
    random: () => 0,
  });
  const socket = (number = sockets.length): StandInSocket => {
    const found = sockets[number - 1];
    if (found === undefined) throw new Error("No such socket");
    return found;
  };
  return { connection, clock, sockets, socket, checks: () => checks };
}

/** A connection with a found song, ready to add. */
function found() {
  const opened = open();
  opened.socket().accept();
  opened.connection.ask(LINK);
  const [ask] = opened.socket().actions;
  if (ask === undefined) throw new Error("Nothing asked");
  opened.socket().tell({ type: "answer", command: ask.command, refused: null });
  opened.socket().tell({ type: "results", lookup: ask.command, videos: [video()] });
  return { ...opened, lookup: ask.command };
}

function accept(socket: StandInSocket, sent: { command: string } | undefined) {
  socket.tell({ type: "answer", command: sent?.command ?? "", refused: null });
}

const adds = (socket: StandInSocket) => socket.actions.filter((sent) => sent.type === "add-song");

test("two quick clicks on Add send one action", () => {
  const { connection, socket, lookup } = found();
  connection.add(video().videoId);
  connection.add(video().videoId);
  expect(adds(socket())).toEqual([
    { type: "add-song", command: expect.any(String), turn: 1, lookup, videoId: video().videoId },
  ]);
});

test("a reconnect repeats an unanswered add once with the same command", () => {
  const { connection, clock, socket, sockets } = found();
  connection.add(video().videoId);
  const [first] = adds(socket(1));
  socket(1).drop(1011);
  clock.advance(1_000);
  socket(2).accept();
  socket(2).tell({ type: "room", view: roomView() as never }); // a later view sends nothing
  expect(adds(socket(2))).toEqual([first]);
  expect(sockets).toHaveLength(2);
});

test("nothing asked before the sleep is sent after it, also by a page that missed it", () => {
  const { connection, clock, socket } = found();
  connection.add(video().videoId);
  connection.setVolume(30);
  connection.end(1);
  socket(1).drop(1011);
  clock.advance(1_000);
  socket(2).accept("person-1", roomView({ turn: 3 }));
  expect(socket(2).actions).toEqual([]);
  expect(connection.state.unanswered).toEqual([]);
  expect(connection.state.lookup).toBeNull();
});

test("while the room sleeps nothing but End room is sent", () => {
  const { connection, socket } = open();
  socket().accept();
  socket().tell({ type: "sleeping", view: sleepingView() });
  connection.setVolume(30);
  connection.skip("play-1");
  connection.ask(LINK);
  connection.readOlder();
  connection.end(2);
  expect(socket().actions.map((sent) => sent.type)).toEqual(["end-room"]);
  expect(connection.state.view).toBeNull();
  expect(connection.state.sleeping).toEqual(sleepingView());
});

test("a room heard to wake on the same connection is shown and connected to once more", () => {
  const { connection, socket, sockets } = open();
  socket().acceptSleeping();
  socket().tell({ type: "room", view: roomView({ turn: 3 }) as never });
  expect(connection.state.view?.turn).toBe(3);
  expect(connection.state.sleeping).toBeNull();
  expect(connection.state.status).toBe("open");
  expect(sockets).toHaveLength(2);
  expect(socket(1).isClosed).toBe(true);
  socket(2).accept("person-1", roomView({ turn: 3 }));
  expect(sockets).toHaveLength(2);
});

test("a question answered while the room sleeps is about that sleep", () => {
  const { connection, socket } = open();
  socket().accept();
  socket().tell({ type: "sleeping", view: sleepingView() });
  connection.end(2);
  expect(socket().actions).toMatchObject([{ type: "end-room", turn: 2 }]);
});

test("a different person after expiry repeats nothing", () => {
  const { connection, clock, socket } = found();
  connection.add(video().videoId);
  socket(1).drop(4001);
  clock.advance(1_000);
  socket(2).accept("person-2");
  expect(socket(2).actions).toEqual([]);
  expect(connection.state.lookup).toBeNull();
  expect(connection.state.unanswered).toEqual([]);
});

test("a different person after a lost connection repeats nothing", () => {
  const { connection, clock, socket } = found();
  connection.add(video().videoId);
  socket(1).drop();
  clock.advance(1_000);
  socket(2).accept("person-2");
  expect(socket(2).actions).toEqual([]);
});

test("an expired session drops actions even for the same person", () => {
  const { connection, clock, socket } = found();
  connection.add(video().videoId);
  socket(1).drop(4001);
  clock.advance(1_000);
  socket(2).accept("person-1");
  expect(socket(2).actions).toEqual([]);
});

test("ending the room shows that it ended and never sends end-room again", () => {
  const { connection, clock, socket, sockets } = open();
  socket().accept();
  connection.end(1);
  socket().tell({ type: "room-ended" });
  socket().drop(4004);
  connection.end(1);
  connection.wake();
  clock.advance(600_000);
  expect(connection.state.status).toBe("ended");
  expect(sockets).toHaveLength(1);
  expect(socket().actions.filter((sent) => sent.type === "end-room")).toHaveLength(1);
});

test("an end-room lost with a 1011 close is repeated", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.end(1);
  socket(1).drop(1011);
  clock.advance(1_000);
  socket(2).accept();
  expect(socket(2).actions).toEqual(socket(1).actions);
});

test("a close for a bad message is not answered by sending it again", () => {
  const { connection, clock, socket } = found();
  connection.add(video().videoId);
  socket(1).drop(4010);
  clock.advance(1_000);
  socket(2).accept();
  expect(socket(2).actions).toEqual([]);
});

test("a refused action is shown and never repeated", () => {
  const { connection, clock, socket } = found();
  connection.add(video().videoId);
  const [add] = adds(socket());
  socket().tell({ type: "answer", command: add?.command ?? "", refused: "limit-reached" });
  const full = { action: "add-song", reason: "limit-reached", videoId: video().videoId };
  expect(connection.state.refused).toEqual(full);
  expect(connection.state.lookup?.status).toBe("found");
  socket(1).drop();
  clock.advance(1_000);
  socket(2).accept();
  expect(socket(2).actions).toEqual([]);
});

test("results stay open after adding, and remember what was added", () => {
  const { connection, socket } = found();
  for (const times of [1, 2]) {
    connection.add(video().videoId);
    expect(adds(socket())).toHaveLength(times);
    accept(socket(), adds(socket()).at(-1));
    expect(connection.state.lookup).toMatchObject({
      status: "found",
      videos: [video()],
      added: [video().videoId],
    });
  }
});

test("results sent again after a reconnect still know what was added", () => {
  const { connection, clock, socket, lookup } = found();
  connection.add(video().videoId);
  accept(socket(), adds(socket())[0]);
  socket(1).drop();
  clock.advance(1_000);
  socket(2).accept();
  socket(2).tell({ type: "results", lookup, videos: [video()] });
  expect(connection.state.lookup).toMatchObject({ added: [video().videoId] });
});

test("a new lookup has added nothing yet", () => {
  const { connection, socket } = found();
  connection.add(video().videoId);
  accept(socket(), adds(socket())[0]);
  connection.ask(LINK);
  const command = socket().actions.at(-1)?.command ?? "";
  socket().tell({ type: "results", lookup: command, videos: [video()] });
  expect(connection.state.lookup).toMatchObject({ added: [] });
});

test("dismissing while the speaker is still looking lets the person ask again at once", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.ask(LINK);
  const [first] = socket().actions;
  clock.advance(10_000);
  connection.dismiss();
  expect(connection.state.lookup).toBeNull();
  expect(connection.state.unanswered).toEqual([]);
  connection.ask(LINK);
  expect(socket().actions.map((sent) => sent.type)).toEqual(["find", "find"]);
  const second = socket().actions[1];
  accept(socket(), first);
  socket().tell({ type: "results", lookup: first?.command ?? "", videos: [video()] });
  clock.advance(5_000); // the first lookup's time is up, not the second's
  expect(connection.state.lookup).toEqual({ status: "asking", command: second?.command });
});

test("a dismissed lookup is not asked again after a reconnect, and listeners hear of it", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.ask(LINK);
  socket(1).drop();
  let changes = 0;
  connection.onChange(() => changes++);
  connection.dismiss();
  expect(changes).toBe(1);
  clock.advance(1_000);
  socket(2).accept();
  expect(socket(2).actions).toEqual([]);
});

test.each([null, "limit-reached"])(
  "an add answered %s after dismissing does not bring the results back",
  (refused) => {
    const { connection, clock, socket } = found();
    connection.add(video().videoId);
    connection.dismiss();
    socket(1).drop();
    clock.advance(1_000);
    socket(2).accept();
    expect(adds(socket(2))).toEqual(adds(socket(1))); // it may already be in the queue
    socket(2).tell({ type: "answer", command: adds(socket(2))[0]?.command ?? "", refused });
    expect(connection.state.lookup).toBeNull();
    expect(connection.state.refused).toEqual(
      refused === null ? null : { action: "add-song", reason: refused, videoId: video().videoId },
    );
  },
);

test("a refusal says which action it was about", () => {
  const { connection, socket } = found();
  connection.add(video().videoId);
  const command = adds(socket())[0]?.command ?? "";
  socket().tell({ type: "answer", command, refused: "limit-reached" });
  const full = { action: "add-song", reason: "limit-reached", videoId: video().videoId };
  expect(connection.state.refused).toEqual(full);
  connection.dismiss();
  expect(connection.state.refused).toBeNull();
});

test("dismissing keeps a refusal to end the room", () => {
  const { connection, socket } = open();
  socket().accept();
  connection.end(1);
  const command = socket().actions[0]?.command ?? "";
  socket().tell({ type: "answer", command, refused: "forbidden" });
  connection.dismiss();
  expect(connection.state.refused).toEqual({ action: "end-room", reason: "forbidden" });
});

test("a computer whose clock is wrong still knows the cloud's time", () => {
  const { connection, clock, socket } = open();
  expect(connection.state.cloudAheadMs).toBe(0);
  clock.nowMs = 500_000;
  const cloudNow = 620_000;
  socket().events.opened();
  socket().tell({ type: "welcome", who: "person-1", expiresAt: 1, now: cloudNow });
  socket().tell({ type: "room", view: roomView() as never });
  expect(connection.state.cloudAheadMs).toBe(120_000);
  const current = play({ measuredAt: cloudNow - 30_000 });
  const now = clock.now() + connection.state.cloudAheadMs;
  expect(elapsedSeconds(current, false, now)).toBe(30);
  socket(1).drop();
  expect(connection.state.cloudAheadMs).toBe(120_000);
  clock.advance(1_000);
  socket(2).events.opened();
  socket(2).tell({ type: "welcome", who: "person-1", expiresAt: 1, now: clock.now() - 5_000 });
  expect(connection.state.cloudAheadMs).toBe(-5_000);
});

test("a link the room would not accept is never sent", () => {
  const { connection, socket } = open();
  socket().accept();
  connection.ask(`${LINK}&x=${"a".repeat(2048)}`);
  expect(socket().sent).toEqual([]);
  expect(connection.state.refused).toEqual({ action: "find", reason: "search-too-long" });
});

test("a lookup without an answer for 15 seconds fails and is not asked again", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.ask(LINK);
  clock.advance(14_999);
  expect(connection.state.lookup?.status).toBe("asking");
  clock.advance(1);
  expect(connection.state.lookup).toMatchObject({ status: "failed", reason: "timed-out" });
  expect(connection.state.unanswered).toEqual([]);
  socket(1).drop();
  clock.advance(1_000);
  socket(2).accept();
  expect(socket(2).actions).toEqual([]);
});

test("results of a lookup this page did not ask for are ignored", () => {
  const { connection, socket } = open();
  socket().accept();
  socket().tell({ type: "results", lookup: "another-tab", videos: [video()] });
  socket().tell({ type: "lookup-failed", lookup: "another-tab", reason: "player-failed" });
  expect(connection.state.lookup).toBeNull();
});

test("a failed lookup says why", () => {
  const { connection, socket } = open();
  socket().accept();
  connection.ask(LINK);
  const command = socket().actions[0]?.command ?? "";
  socket().tell({ type: "lookup-failed", lookup: command, reason: "player-failed" });
  expect(connection.state.lookup).toMatchObject({ status: "failed", reason: "player-failed" });
});

test("a first attempt that never opened is repeated as deliberate", async () => {
  const { clock, socket, sockets, checks } = open();
  socket().drop();
  await until(() => checks() === 1);
  await Promise.resolve();
  clock.advance(1_000);
  expect(sockets.map((each) => each.deliberate)).toEqual([true, true]);
});

test("after a connection has opened, later ones are not deliberate", () => {
  const { clock, socket } = open();
  socket(1).accept();
  socket(1).drop();
  clock.advance(1_000);
  expect(socket(1).deliberate).toBe(true);
  expect(socket(2).deliberate).toBe(false);
});

test("a refused connection with an expired session shows signed out", async () => {
  const { connection, clock, socket, sockets } = open({ signedOut: () => true });
  socket().drop();
  await until(() => connection.state.status === "signed-out");
  clock.advance(600_000);
  expect(sockets).toHaveLength(1);
});

test("a refused connection with a valid session is tried again", async () => {
  const { connection, clock, socket, sockets, checks } = open();
  socket().drop();
  await until(() => checks() === 1);
  await Promise.resolve();
  clock.advance(999);
  expect(sockets).toHaveLength(1);
  clock.advance(1);
  expect(sockets).toHaveLength(2);
  expect(connection.state.status).toBe("connecting");
});

test("a room that accepts and then closes is asked less and less often", () => {
  const { clock, socket, sockets } = open();
  for (const [index, delay] of [1_000, 1_000, 2_000, 4_000].entries()) {
    socket(index + 1).accept();
    socket(index + 1).drop(1011);
    clock.advance(delay - 1);
    expect(sockets).toHaveLength(index + 1);
    clock.advance(1);
    expect(sockets).toHaveLength(index + 2);
  }
  socket(5).accept();
  clock.advance(60_000);
  expect(socket(5).sent).toEqual(["ping"]);
  socket(5).pong();
  socket(5).drop(1011);
  clock.advance(1_000);
  expect(sockets).toHaveLength(6);
});

test("a connection that no longer answers is replaced", () => {
  const { clock, socket, sockets } = open();
  socket().accept();
  clock.advance(70_000);
  expect(socket(1).isClosed).toBe(true);
  clock.advance(1_000);
  expect(sockets).toHaveLength(2);
});

test("wake() skips the waiting time", () => {
  const { connection, clock, socket, sockets } = open();
  socket().accept();
  socket().drop();
  connection.wake();
  expect(sockets).toHaveLength(2);
  clock.advance(600);
  connection.wake();
  expect(sockets).toHaveLength(2);
});

test("wake() checks an open connection with a keep-alive", () => {
  const { connection, clock, socket, sockets } = open();
  socket().accept();
  connection.wake();
  connection.wake();
  expect(socket().sent).toEqual(["ping"]);
  clock.advance(10_000);
  expect(socket(1).isClosed).toBe(true);
  clock.advance(1_000);
  expect(sockets).toHaveLength(2);
});

test("wake() fails a lookup that waited while the computer slept", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.ask(LINK);
  clock.nowMs += 20_000; // timers stand still in a sleeping computer
  connection.wake();
  expect(connection.state.lookup).toMatchObject({ status: "failed", reason: "timed-out" });
});

test("a deliberate action while waiting to reconnect goes at once", () => {
  const { connection, socket, sockets } = open();
  socket().accept();
  socket().drop();
  connection.ask(LINK);
  expect(sockets).toHaveLength(2);
  socket(2).accept();
  expect(socket(2).actions).toMatchObject([{ type: "find", text: LINK }]);
});

test("a person the room does not know is not tried again", () => {
  const { connection, clock, socket, sockets } = open();
  socket().events.opened();
  socket().drop(4003);
  clock.advance(600_000);
  expect(connection.state.status).toBe("not-a-member");
  expect(sockets).toHaveLength(1);
});

test("close() stops everything", () => {
  const { connection, clock, socket, sockets } = open();
  socket().accept();
  connection.close();
  socket().drop();
  clock.advance(600_000);
  connection.wake();
  expect(socket().isClosed).toBe(true);
  expect(sockets).toHaveLength(1);
});

test("an answer after the page gave up is ignored", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.ask(LINK);
  const command = socket().actions[0]?.command ?? "";
  clock.advance(15_000);
  socket().tell({ type: "results", lookup: command, videos: [video()] });
  expect(connection.state.lookup).toMatchObject({ status: "failed", reason: "timed-out" });
});

test("wake() leaves a connection that is still opening alone", () => {
  const { connection, clock, socket, sockets } = open();
  socket(1).accept();
  socket(1).drop();
  clock.advance(1_000);
  connection.wake();
  socket(2).accept();
  clock.advance(59_999);
  expect(socket(2).sent).toEqual([]);
  expect(socket(2).isClosed).toBe(false);
  expect(sockets).toHaveLength(2);
});

test("a move lost with the connection is repeated once with the same command", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.move("entry-1", 2);
  connection.move("entry-2", 0); // one move at a time
  const [first] = socket(1).actions;
  expect(socket(1).actions).toEqual([
    { type: "move-song", command: expect.any(String), turn: 1, entry: "entry-1", toIndex: 2 },
  ]);
  socket(1).drop(1011);
  clock.advance(1_000);
  socket(2).accept();
  socket(2).tell({ type: "room", view: roomView() as never });
  expect(socket(2).actions).toEqual([first]);
  accept(socket(2), first);
  expect(connection.state.arranged).toEqual({ action: "move-song", entry: "entry-1" });
  connection.move("entry-2", 0);
  expect(connection.state.arranged).toBeNull();
});

test("a second remove of the same song is not sent, one of another song is", () => {
  const { connection, socket } = open();
  socket().accept();
  connection.remove("entry-1");
  connection.remove("entry-1");
  connection.remove("entry-2");
  const sent = socket().actions;
  expect(sent).toMatchObject([
    { type: "remove-song", entry: "entry-1" },
    { type: "remove-song", entry: "entry-2" },
  ]);
  accept(socket(), sent[0]);
  expect(connection.state.arranged).toEqual({ action: "remove-song", entry: "entry-1" });
});

test("closing the results keeps a refusal about the queue", () => {
  const { connection, socket } = open();
  socket().accept();
  connection.remove("entry-1");
  const command = socket().actions[0]?.command ?? "";
  socket().tell({ type: "answer", command, refused: "not-waiting" });
  connection.dismiss();
  const refusal = { action: "remove-song", reason: "not-waiting", entry: "entry-1" };
  expect(connection.state.refused).toEqual(refusal);
});

test("after a lost connection only the newest volume is repeated", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.setVolume(60);
  connection.setVolume(40);
  socket(1).drop();
  clock.advance(1_000);
  socket(2).accept();
  expect(socket(2).actions).toMatchObject([{ type: "set-volume", percent: 40 }]);
});

test("one skip, and one pause or resume, wait for an answer at a time", () => {
  const { connection, socket } = open();
  socket().accept();
  connection.skip("play-1");
  connection.skip("play-2");
  connection.pause("play-1");
  connection.resume("play-1");
  connection.pause(null);
  expect(socket().actions.map((sent) => sent.type)).toEqual(["skip-song", "pause-room"]);
  accept(socket(), socket().actions[1]);
  connection.resume(null);
  expect(socket().actions.at(-1)).toMatchObject({ type: "resume-room", play: null });
});

test("after a lost connection one vote is opened and only the newest ballot repeated", () => {
  const { connection, clock, socket } = open();
  socket().accept();
  connection.openVote("play-1");
  connection.openVote("play-1");
  connection.castVote("play-1", "keep");
  connection.castVote("play-1", "keep");
  connection.castVote("play-1", "skip");
  socket(1).drop();
  clock.advance(1_000);
  socket(2).accept();
  expect(socket(2).actions).toMatchObject([
    { type: "open-vote", play: "play-1" },
    { type: "cast-vote", play: "play-1", choice: "skip" },
  ]);
  expect(socket(2).actions).toHaveLength(2);
});
