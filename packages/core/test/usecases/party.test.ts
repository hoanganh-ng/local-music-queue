import { expect, test } from "vitest";
import {
  attemptKey,
  type ConnectionId,
  connectionId,
  personId,
  playerId,
  playId,
} from "../../src/domain/ids.ts";
import { DEFAULT_VOLUME, VOTE_LENGTH_MS } from "../../src/domain/limits.ts";
import type { Profile } from "../../src/domain/members.ts";
import { addSong } from "../../src/usecases/add-song.ts";
import { castVote } from "../../src/usecases/cast-vote.ts";
import { disconnectMember } from "../../src/usecases/disconnect-member.ts";
import { disconnectPlayer } from "../../src/usecases/disconnect-player.ts";
import { endRoom } from "../../src/usecases/end-room.ts";
import { joinRoom } from "../../src/usecases/join-room.ts";
import type { RoomMessage } from "../../src/usecases/messages.ts";
import { offerPairingCode } from "../../src/usecases/offer-pairing-code.ts";
import { openVote } from "../../src/usecases/open-vote.ts";
import { pairPlayer } from "../../src/usecases/pair-player.ts";
import { readActivity } from "../../src/usecases/read-activity.ts";
import { receiveLookup } from "../../src/usecases/receive-lookup.ts";
import { reportEnded } from "../../src/usecases/report-ended.ts";
import { reportPosition } from "../../src/usecases/report-position.ts";
import { reportStarted } from "../../src/usecases/report-started.ts";
import { routePlayer } from "../../src/usecases/route-player.ts";
import { searchSongs } from "../../src/usecases/search-songs.ts";
import { setVolume } from "../../src/usecases/set-volume.ts";
import { startRoom } from "../../src/usecases/start-room.ts";
import { watchRoom } from "../../src/usecases/watch-room.ts";
import { SECOND } from "../domain/builders.ts";
import {
  ann,
  ben,
  cur,
  follow,
  owner,
  Party,
  PLAYER,
  party,
  speaker,
  startedCount,
  video,
  World,
} from "./world.ts";

type Playback = Extract<RoomMessage, { type: "playback" }>;

type Disturbance =
  | "the save of each add fails once"
  | "every member request is sent twice"
  | "Ben's page is dead"
  | "every command is repeated and comes back late";

const OWNER_TAB = connectionId("tab-sub-owner");
const ANN_TAB = connectionId("tab-sub-ann");
const ANN_LAPTOP = connectionId("laptop-1");
const ANN_LAPTOP_AGAIN = connectionId("laptop-2");
const BEN_TAB = connectionId("tab-sub-ben");
const SCREEN = connectionId("screen-1");
const PLAYER_AGAIN = connectionId("player-2");

const dora: Profile = { id: personId("sub-dora"), name: "Dora", picture: null };
const doraSpeaker = playerId("speaker-dora");
const DORA_TAB = connectionId("tab-sub-dora");
const DORA_PLAYER = connectionId("player-dora");

const ok = { ok: true };

/** What runs are compared by. IDs may differ between runs, so songs stand in for them. */
type Story = {
  readonly log: readonly string[];
  readonly commanded: readonly (string | null)[];
  readonly heard: {
    readonly started: readonly (string | null)[];
    readonly playing: string | null;
    readonly isPaused: boolean;
    readonly volume: number;
  };
  readonly private: readonly string[];
};

const wholeStory: Story = {
  log: [
    "joined", // the owner, by starting the room
    "joined",
    "joined",
    "song-added",
    "song-added",
    "song-started",
    "vote-opened",
    "vote-closed",
    "player-lost",
    "player-returned",
    "song-started",
    "auto-picked",
  ],
  commanded: [null, "A", "A", "B", "C"], // nothing on arrival, and A once more on return
  heard: { started: ["A", "B", "C"], playing: "C", isPaused: false, volume: DEFAULT_VOLUME },
  private: [
    `results to ${ANN_TAB}`,
    `results to ${ANN_LAPTOP}`,
    `results to ${ANN_TAB}`,
    `results to ${ANN_LAPTOP}`,
    `lookup-failed to ${OWNER_TAB}`,
  ],
};

function titleOf({ play }: Playback): string | null {
  if (play === null) return null;
  const title = ["A", "B", "C"].find((name) => video(name).videoId === play.videoId);
  if (title === undefined) throw new Error("The room played a song nobody chose");
  return title;
}

/** Each command twice, and once more after the next one. */
function repeatedAndLate(commands: readonly Playback[]): Playback[] {
  return commands.flatMap((command, i) => [
    command,
    command,
    ...commands.slice(Math.max(0, i - 1), i),
  ]);
}

/** Another owner's room in the same world, with one song playing and one waiting. */
async function openDorasRoom(w: World): Promise<Party> {
  w.online.add(doraSpeaker);
  const offer = await offerPairingCode(w.deps, doraSpeaker);
  if (!offer.ok) throw new Error(offer.reason);
  const claim = { by: dora.id, code: offer.code, attemptKey: attemptKey("dora") };
  expect(await pairPlayer(w.deps, claim)).toEqual(ok);
  const started = await startRoom(w.deps, dora);
  if (!started.ok) throw new Error(started.reason);
  const p = new Party(w, started.room);
  await p.join(dora);
  expect(await p.connect(null, DORA_PLAYER)).toEqual(ok);
  expect(await p.add(dora.id, "Dora 1")).toEqual(ok);
  expect(await p.add(dora.id, "Dora 2")).toEqual(ok); // so no mix is due during the party
  expect(await reportStarted(w.deps, p.player(DORA_PLAYER), cur(p))).toEqual(ok);
  return p;
}

/** Everything the world holds about Dora's room, and everything it sent there. */
function dorasSide(w: World, { room }: Party) {
  const messages = [...w.to(DORA_TAB), ...w.to(DORA_PLAYER)];
  const notices = w.notices.filter(({ player }) => player === doraSpeaker);
  return structuredClone({ saved: w.rooms.get(room), messages, notices });
}

/** One party, step after step, through public actions only. A disturbance must not change its story. */
async function wholeParty(disturbance: Disturbance | null = null) {
  const w = new World();
  const { deps } = w;
  const dorasRoom = await openDorasRoom(w);
  const dorasSideBefore = dorasSide(w, dorasRoom);
  expect(dorasSideBefore.messages.map(({ type }) => type)).toContain("playback");
  if (disturbance === "Ben's page is dead") w.dead.add(BEN_TAB);

  const commands = () => [...w.playback(PLAYER), ...w.playback(PLAYER_AGAIN)];
  /** What the stand-in player makes of the commands, as they reach it in this run. */
  const heard = () => {
    const sent = commands();
    const isDisturbed = disturbance === "every command is repeated and comes back late";
    return follow(isDisturbed ? repeatedAndLate(sent) : sent);
  };

  // Pair: the speaker shows a code and the owner types it.
  expect(await routePlayer(deps, speaker)).toBe("unpaired");
  const offer = await offerPairingCode(deps, speaker);
  if (!offer.ok) throw new Error(offer.reason);
  const claim = { by: owner.id, code: offer.code, attemptKey: attemptKey("owner") };
  expect(await pairPlayer(deps, claim)).toEqual(ok);
  await w.advance(0);
  expect(await routePlayer(deps, speaker)).toBe("wait");

  // Open: the owner taps start twice, and the speaker goes to the one room.
  const started = await startRoom(deps, owner);
  if (!started.ok) throw new Error(started.reason);
  const { room } = started;
  expect(await startRoom(deps, owner)).toEqual({ ok: true, room });
  expect(w.notices.filter(({ player }) => player === speaker)).toEqual([
    { player: speaker, notice: { type: "go-to-room", room } },
  ]);
  const p = new Party(w, room);
  expect(await routePlayer(deps, speaker)).toEqual({ room, pairing: p.player().pairing });

  const activity = () => w.record(room).room.lastActivityAt;
  const events = () => w.rooms.get(room)?.log.map((entry) => entry.event) ?? [];
  const viewOn = (tab: ConnectionId) =>
    w
      .to(tab)
      .filter((message) => message.type === "room")
      .at(-1)?.view;
  const memberTabs = [OWNER_TAB, ANN_TAB, BEN_TAB].filter((tab) => !w.dead.has(tab));

  /** Runs one event, then checks that the speaker was only told about the play the room has now. */
  async function watched<R>(event: () => Promise<R>): Promise<R> {
    const before = commands().length;
    const result = await event();
    for (const { play } of commands().slice(before)) {
      expect(play?.id ?? null).toBe(p.current?.id ?? null);
    }
    expect(heard().playing).toBe(p.current?.id ?? null);
    return result;
  }

  /** Something that is no person's doing. It comes a second later, so activity would show. */
  async function inBackground(event: () => Promise<{ readonly ok: boolean }>): Promise<void> {
    await w.advance(SECOND);
    const before = activity();
    expect(before).toBeLessThan(w.now);
    expect(await watched(event)).toMatchObject(ok);
    expect(activity()).toBe(before);
  }

  /** A member's request, which must count as activity. Its repeat comes a second later. */
  async function request(send: () => Promise<{ readonly ok: boolean }>): Promise<void> {
    expect(await watched(send)).toEqual(ok);
    expect(activity()).toBe(w.now);
    if (disturbance !== "every member request is sent twice") return;
    await w.advance(SECOND);
    const before = structuredClone(w.rooms.get(room));
    expect(await watched(send)).toEqual(ok);
    expect(w.rooms.get(room)).toEqual(before);
  }

  async function stepIsOver(): Promise<void> {
    await watched(() => w.advance(0));
    expect(dorasSide(w, dorasRoom)).toEqual(dorasSideBefore);
  }

  expect(await p.openTab(owner)).toMatchObject(ok);
  await inBackground(() => p.connect());
  await stepIsOver();

  // Join: Ann with two devices, Ben with one. A big screen watches.
  const guestsJoined = () =>
    events().flatMap((event) =>
      event.type === "joined" && event.person !== owner.id ? [event.person] : [],
    );
  await p.join(ann);
  const { code } = w.record(room).room;
  const again = { code, attemptKey: attemptKey("key-Ann"), profile: ann };
  expect(await joinRoom(deps, again)).toMatchObject({ ok: true, room });
  expect(await p.openTab(ann, ANN_LAPTOP)).toMatchObject(ok);
  await p.join(ben);
  w.open.push({ id: SCREEN, person: "screen", room });
  await inBackground(() => watchRoom(deps, room));
  await stepIsOver();
  expect(guestsJoined()).toEqual([ann.id, ben.id]);

  // Select: Ann finds and adds A, then B. The owner's own search fails.
  async function findAndAdd(name: string): Promise<void> {
    const ask = p.from(ann.id);
    await request(() => searchSongs(deps, ask, name));
    const answer = { lookup: ask.command, videos: [video(name)] };
    await inBackground(() => receiveLookup(deps, p.player(), answer));
    const add = p.from(ann.id);
    const send = () => addSong(deps, add, { lookup: ask.command, videoId: video(name).videoId });
    if (disturbance === "the save of each add fails once") {
      const before = structuredClone({ saved: w.rooms.get(room), sent: w.sent });
      w.failNext = "room.change";
      await expect(send()).rejects.toThrow("Failed room.change");
      expect({ saved: w.rooms.get(room), sent: w.sent }).toEqual(before);
    }
    await request(send);
  }
  await findAndAdd("A");
  await findAndAdd("B");
  const failing = p.from(owner.id);
  await request(() => searchSongs(deps, failing, "nothing"));
  const failure = { lookup: failing.command, videos: null };
  await inBackground(() => receiveLookup(deps, p.player(), failure));
  await stepIsOver();
  expect(commands().map(titleOf)).toEqual([null, "A"]);
  expect(p.waiting).toEqual(["B"]);

  // Start: A sounds. Nobody asks for a mix while B waits.
  const playA = cur(p);
  await inBackground(() => reportStarted(deps, p.player(), playA));
  await stepIsOver();
  expect(viewOn(ANN_TAB)?.current).toMatchObject({ play: playA, isStarting: false });
  expect(w.to(PLAYER).filter(({ type }) => type === "find-mix")).toEqual([]);

  // Vote: Ann would skip A, Ben keeps it, and the time runs out.
  const opening = p.from(ann.id);
  await request(() => openVote(deps, opening, playA));
  const keeping = p.from(ben.id);
  await request(() => castVote(deps, keeping, playA, "keep"));
  expect(viewOn(ANN_TAB)?.vote).toMatchObject({ mine: "skip", totals: { skip: 1, keep: 1 } });
  await inBackground(async () => {
    await w.advance(VOTE_LENGTH_MS); // only the saved wake-up closes the vote
    return ok;
  });
  await stepIsOver();
  expect(cur(p)).toBe(playA);
  expect(viewOn(ANN_TAB)?.vote).toBeNull();
  expect(events().at(-1)).toEqual({
    type: "vote-closed",
    result: "keep",
    totals: { skip: 1, keep: 1 },
  });

  // Lose: the speaker drops out at 43 seconds, and Ann's laptop for a moment too.
  const at = { play: playA, seconds: 42, number: 1 };
  await inBackground(() => reportPosition(deps, p.player(), at));
  await inBackground(() => disconnectPlayer(deps, p.player()));
  await inBackground(async () => {
    w.open.splice(
      w.open.findIndex(({ id }) => id === ANN_LAPTOP),
      1,
    );
    await disconnectMember(deps, { room, person: ann.id, connection: ANN_LAPTOP });
    return p.openTab(ann, ANN_LAPTOP_AGAIN);
  });
  await stepIsOver();
  for (const tab of memberTabs) {
    const view = viewOn(tab);
    expect(view?.isSpeakerOnline).toBe(false);
    expect(view?.waiting.map(({ song }) => song.title)).toEqual(["B"]);
  }

  // Return: the speaker comes back with nothing, and takes A up where it was.
  await inBackground(() => p.connect(null, PLAYER_AGAIN));
  expect(w.playback(PLAYER_AGAIN)).toMatchObject([{ play: { id: playA, fromSeconds: 43 } }]);
  await inBackground(() => reportStarted(deps, p.player(PLAYER_AGAIN), playA));
  await stepIsOver();
  expect(startedCount(p)).toBe(1);
  expect(viewOn(ANN_TAB)).toMatchObject({ isSpeakerOnline: true, current: { isStarting: false } });

  // Auto: A ends, B plays, and the app finds C to follow it.
  const mixes = () => w.to(PLAYER_AGAIN).filter((message) => message.type === "find-mix");
  await inBackground(() => reportEnded(deps, p.player(PLAYER_AGAIN), playA));
  const playB = cur(p);
  await inBackground(() => reportStarted(deps, p.player(PLAYER_AGAIN), playB));
  expect(mixes()).toMatchObject([{ seed: video("A").videoId }]);
  for (const { lookup } of mixes()) {
    const answer = { lookup, videos: [video("C")] };
    await inBackground(() => receiveLookup(deps, p.player(PLAYER_AGAIN), answer));
  }
  await inBackground(() => reportEnded(deps, p.player(PLAYER_AGAIN), playB));
  await stepIsOver();
  expect(p.current?.entry).toMatchObject({ addedBy: "auto", song: { title: "C" } });
  expect(commands().filter((command) => titleOf(command) === "C")).toHaveLength(1);

  // The log as Ben may read it. Opening a vote is also a ballot, so that line has no name.
  await inBackground(async () => {
    const page = await readActivity(deps, { room, person: ben.id, before: null });
    if (!page.ok) return page;
    const lines = page.lines.map(({ event }) => event).reverse();
    expect(lines.map(({ type }) => type)).toEqual(events().map(({ type }) => type));
    expect(lines.filter(({ type }) => type === "vote-opened")).toEqual([{ type: "vote-opened" }]);
    return page;
  });
  const log = events().map(({ type }) => type);
  const { pairing } = p.player();
  const { started: plays, playing, isPaused, volume } = heard();
  const songOf = new Map(commands().map((command) => [command.play?.id, titleOf(command)]));

  // End: everyone is told, and nothing of the room is left but the pairing.
  const ending = p.from(owner.id);
  expect(await endRoom(deps, ending)).toEqual(ok);
  if (disturbance === "every member request is sent twice") {
    expect(await endRoom(deps, ending)).toEqual({ ok: false, reason: "room-ended" });
  }
  await w.advance(0);
  const told = w.sent.filter(({ message }) => message.type === "room-ended").map(({ to }) => to);
  expect(told.sort()).toEqual([...memberTabs, ANN_LAPTOP_AGAIN, SCREEN, PLAYER_AGAIN].sort());
  expect(w.to(PLAYER_AGAIN).at(-1)).toEqual({ type: "room-ended" });
  expect([...w.rooms.keys()]).toEqual([dorasRoom.room]);
  expect(w.registry.registry.openRooms.rooms.map(({ id }) => id)).toEqual([dorasRoom.room]);
  expect(w.registry.starting).toEqual([]);
  expect(new Map(w.registry.pairingIds).get(owner.id)).toBe(pairing);
  expect(await routePlayer(deps, speaker)).toBe("wait");
  expect(await joinRoom(w.copy().deps, again)).toEqual({ ok: false, reason: "no-such-room" });
  expect(dorasSide(w, dorasRoom)).toEqual(dorasSideBefore);

  const story: Story = {
    log,
    commanded: commands().map(titleOf),
    heard: {
      started: plays.map((id) => songOf.get(id) ?? null),
      playing: songOf.get(playing ?? undefined) ?? null,
      isPaused,
      volume,
    },
    private: w.sent
      .filter(({ to }) => to !== DORA_TAB)
      .filter(({ message: { type } }) => type === "results" || type === "lookup-failed")
      .map(({ to, message }) => `${message.type} to ${to}`),
  };
  return { story, sent: w.sent };
}

test("a whole party runs from pairing to the end", async () => {
  const { story } = await wholeParty();
  expect(story).toEqual(wholeStory);
});

test.each<Disturbance>([
  "the save of each add fails once",
  "every member request is sent twice",
  "Ben's page is dead",
  "every command is repeated and comes back late",
])("the party is the same when %s", async (disturbance) => {
  const undisturbed = await wholeParty();
  const { story } = await wholeParty(disturbance);
  expect(story).toEqual(undisturbed.story);
});

test("a dead page changes nothing that anyone else is sent", async () => {
  const undisturbed = await wholeParty();
  const { sent } = await wholeParty("Ben's page is dead");
  expect(undisturbed.sent.some(({ to }) => to === BEN_TAB)).toBe(true);
  expect(sent).toEqual(undisturbed.sent.filter(({ to }) => to !== BEN_TAB));
});

test("a volume change costs one read and one write, and opening the log no write", async () => {
  const p = await party();
  const { count, deps } = p.world;
  await p.add(owner.id, "one");
  await p.add(owner.id, "two");
  const cost = async (action: () => Promise<{ readonly ok: boolean }>) => {
    const before = { ...count };
    expect(await action()).toMatchObject(ok);
    return {
      roomReads: count.roomReads - before.roomReads,
      roomWrites: count.roomWrites - before.roomWrites,
      logReads: count.logReads - before.logReads,
      registryReads: count.registryReads - before.registryReads,
      registryWrites: count.registryWrites - before.registryWrites,
    };
  };
  const none = { roomReads: 0, roomWrites: 0, logReads: 0, registryReads: 0, registryWrites: 0 };
  expect(await cost(() => setVolume(deps, p.from(owner.id), 40))).toEqual({
    ...none,
    roomReads: 1,
    roomWrites: 1,
  });
  const newest = { room: p.room, person: owner.id, before: null };
  expect(await cost(() => readActivity(deps, newest))).toEqual({
    ...none,
    roomReads: 1,
    logReads: 1,
  });
});

/** A hand-made command. The play is named after its song. */
function command(number: number, play: string | null, changes: Partial<Playback> = {}): Playback {
  const wanted =
    play === null ? null : { id: playId(play), videoId: video(play).videoId, fromSeconds: 0 };
  return { type: "playback", number, play: wanted, isPaused: false, volume: 100, ...changes };
}

test("the stand-in player leaves a play it holds running, and takes the newest settings", () => {
  const held = [command(1, "A"), command(2, "A", { isPaused: true, volume: 30 })];
  expect(follow(held)).toEqual({ started: ["A"], playing: "A", isPaused: true, volume: 30 });
});

test("the stand-in player starts a new play, stops for none, and never restarts an old one", () => {
  const commands = [command(1, "A"), command(2, "B"), command(3, null), command(4, "A")];
  const after = (count: number) => follow(commands.slice(0, count));
  expect(after(2)).toMatchObject({ started: ["A", "B"], playing: "B" });
  expect(after(3)).toMatchObject({ started: ["A", "B"], playing: null });
  expect(after(4)).toMatchObject({ started: ["A", "B"], playing: null });
});

test("the stand-in player ignores an older command that arrives late", () => {
  const late = command(1, "A", { isPaused: true, volume: 30 });
  expect(follow([command(2, "B"), late])).toEqual({
    started: ["B"],
    playing: "B",
    isPaused: false,
    volume: 100,
  });
});
