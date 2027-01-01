import type { FromPage } from "@lmq/protocol/from-page.ts";
import type { LogLine } from "@lmq/protocol/log-line.ts";
import type { Scene } from "./scenes.ts";

type ShownEvent = LogLine["event"];

const uptown = { title: "Uptown Funk", videoId: "OPf0YbXqDm0" };
const shape = { title: "Shape of You", videoId: "JGwWNGJdvx8" };
const gangnam = { title: "Gangnam Style", videoId: "9bZkp7q19f0" };
const numb = { title: "Numb", videoId: "kXYiU_JCYtU" };
const hello = { title: "Hello", videoId: "YQHsXMglC9A" };

/** A person's event, marked as the reader's own for the one named. */
const by = (name: string, me: string) => ({ by: name, isMine: name === me });

/** Lines with their cursors, a minute apart unless a gap in minutes is given before one. */
function lines(items: readonly (ShownEvent | number)[], from: number): LogLine[] {
  const made: LogLine[] = [];
  let at = from;
  for (const item of items) {
    if (typeof item === "number") at += item * 60_000;
    else {
      at += 30_000;
      made.push({ cursor: made.length + 1, at, event: item });
    }
  }
  return made;
}

/** What the mockup shows, ending as a room does while a song plays. */
function usual(me: string, now: number): LogLine[] {
  const added = (who: string, entry: typeof numb): ShownEvent => ({
    type: "song-added",
    entry,
    ...by(who, me),
  });
  return lines(
    [
      { type: "joined", person: "Tom", isMine: false },
      { type: "paused", ...by("Minh", me) },
      { type: "resumed", ...by("Minh", me) },
      15,
      { type: "auto-picked", entry: gangnam },
      added("Lan", hello),
      added("Lan", shape),
      { type: "song-started", entry: gangnam },
      added("Hoa", numb),
      { type: "vote-closed", result: "skip", totals: { skip: 4, keep: 1 } },
      { type: "song-skipped", entry: gangnam, by: null, isMine: false },
      added("Tom", uptown),
      { type: "song-moved", entry: uptown, ...by("Minh", me) },
      { type: "song-started", entry: uptown },
    ],
    now - 40 * 60_000,
  );
}

/** One line of every kind, with the reader among those who did them. */
function everyKind(me: string, now: number): LogLine[] {
  return lines(
    [
      { type: "joined", person: me, isMine: true },
      { type: "joined", person: "Tom", isMine: false },
      { type: "song-added", entry: numb, ...by("Tom", me) },
      { type: "song-removed", entry: hello, ...by("Tom", me) },
      { type: "song-moved", entry: shape, ...by(me, me) },
      { type: "auto-picked", entry: gangnam },
      { type: "song-started", entry: gangnam },
      { type: "vote-opened" },
      { type: "vote-closed", result: "keep", totals: { skip: 1, keep: 3 } },
      { type: "song-skipped", entry: gangnam, by: null, isMine: false },
      12,
      { type: "song-skipped", entry: uptown, ...by("Lan", me) },
      { type: "song-failed", entry: hello, why: "This song is not available" },
      { type: "paused", ...by(me, me) },
      { type: "resumed", ...by(me, me) },
      { type: "auto-queue-switched", enabled: false, ...by("Lan", me) },
      { type: "auto-queue-switched", enabled: true, ...by("Lan", me) },
      { type: "auto-queue-rested" },
      { type: "auto-queue-woke" },
      { type: "paused-after-failures" },
      { type: "player-lost" },
      { type: "player-returned" },
    ],
    now - 60 * 60_000,
  );
}

const longName = "Nguyễn Thị Phương Thảo Quỳnh Anh của phòng kế toán tầng bảy";
const longTitle =
  "Những bản nhạc Việt Nam hay nhất mọi thời đại 🎵 tuyển chọn đặc biệt cho buổi chiều làm việc ở văn phòng, nghe mãi không chán";
const unbroken = "Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

function long(me: string, now: number): LogLine[] {
  const entry = { ...numb, title: longTitle };
  const solid = { ...hello, title: unbroken };
  return lines(
    [
      { type: "joined", person: unbroken, isMine: false },
      { type: "song-added", entry, ...by(longName, me) },
      { type: "song-added", entry: solid, ...by(longName, me) },
      { type: "song-added", entry: solid, ...by(unbroken, me) },
      { type: "song-added", entry: numb, ...by("🦊 Fox", me) },
      { type: "song-added", entry, ...by(me, me) },
      { type: "song-added", entry: solid, ...by(me, me) },
      { type: "song-failed", entry: solid, why: "This song cannot be played outside YouTube" },
      { type: "song-started", entry },
    ],
    now - 30 * 60_000,
  );
}

/** Many lines, for scrolling and Show older. */
function many(count: number, me: string, now: number): LogLine[] {
  const people = ["Lan", "Tom", "Hoa", me];
  const songs = [uptown, shape, gangnam, numb, hello];
  const items = Array.from({ length: count }, (_, at): (ShownEvent | number)[] => {
    const entry = songs[at % songs.length] ?? numb;
    const name = people[Math.floor(at / 3) % people.length] ?? me;
    const event: ShownEvent =
      at % 5 === 4
        ? { type: "song-started", entry }
        : { type: "song-added", entry, ...by(name, me) };
    return at % 17 === 16 ? [11, event] : [event];
  });
  return lines(items.flat(), now - count * 60_000);
}

/** The newest 50 before a cursor, or of all without one, as the room answers. */
export function listOf(log: readonly LogLine[], before: number | null) {
  const older = log.filter((line) => before === null || line.cursor < before);
  const page = older.slice(-50).toReversed();
  return { type: "activity", before, lines: page, hasOlder: older.length > page.length };
}

export function answerRead(log: readonly LogLine[], sent: FromPage): readonly object[] {
  return sent.type === "read-activity" ? [listOf(log, sent.before)] : [];
}

/** A queue long enough to scroll under the tab. */
function longQueue(view: object): object {
  const songs = [shape, gangnam, numb, hello, uptown];
  const waiting = Array.from({ length: 12 }, (_, at) => {
    const song = songs[at % songs.length] ?? numb;
    const details = { ...song, channel: "A Channel", durationSeconds: 240 };
    return { entry: `q${at}`, song: details, addedBy: "Lan", isMine: false, canRemove: true };
  });
  return { ...view, waiting };
}

type Room = {
  scene: (id: string, name: string, view: object, more?: Partial<Scene>) => Scene;
  guest: object;
  owner: object;
  now: number;
};

/** The chat. A laptop's alone, since the tab is. */
export function activityScenes({ scene, guest, owner, now }: Room): readonly Scene[] {
  const chat = (id: string, name: string, view: object, log: LogLine[]) =>
    scene(id, name, view, { log, press: "Activity" });
  /** A phone's tab over a long, scrolled queue, and its drawer. */
  const phone = (id: string, name: string, view: object, me: string, more: Partial<Scene>) =>
    scene(id, name, longQueue(view), { log: usual(me, now), ...more });
  const news = [
    { cursor: 99, at: now, event: { type: "joined" as const, person: "Mai", isMine: false } },
  ];
  // The owner of the mockup is Minh and its guest Hoa.
  return [
    phone("room-tab", "Room, phone, tab over a long queue, owner", owner, "Minh", {
      scrolled: 420,
    }),
    phone("room-tab-guest", "Room, phone, tab over a long queue, guest", guest, "Hoa", {
      scrolled: 420,
    }),
    phone("room-tab-news", "Room, phone, tab with its dot, owner", owner, "Minh", {
      scrolled: 420,
      news,
    }),
    phone("room-tab-news-guest", "Room, phone, tab with its dot, guest", guest, "Hoa", {
      scrolled: 420,
      news,
    }),
    phone("room-drawer", "Room, phone, drawer, owner", owner, "Minh", {
      press: "Activity",
    }),
    phone("room-drawer-guest", "Room, phone, drawer, guest", guest, "Hoa", {
      press: "Activity",
    }),
    scene("room-drawer-many", "Room, phone, drawer, 130 lines", guest, {
      log: many(130, "Hoa", now),
      press: "Activity",
    }),
    chat("room-activity", "Room, activity, owner", owner, usual("Minh", now)),
    chat("room-activity-guest", "Room, activity, guest", guest, usual("Hoa", now)),
    chat(
      "room-activity-paused",
      "Room, activity, paused",
      { ...guest, pausedBecause: "owner" },
      usual("Hoa", now),
    ),
    chat(
      "room-activity-empty",
      "Room, activity, no song, one line",
      { ...guest, current: null },
      lines([{ type: "joined", person: "Minh", isMine: false }], now - 60_000),
    ),
    chat("room-activity-kinds", "Room, every kind of line, owner", owner, everyKind("Minh", now)),
    chat(
      "room-activity-kinds-guest",
      "Room, every kind of line, guest",
      guest,
      everyKind("Hoa", now),
    ),
    chat("room-activity-long", "Room, activity, long names and titles", guest, long("Hoa", now)),
    chat("room-activity-many", "Room, activity, 130 lines", guest, many(130, "Hoa", now)),
    chat("room-activity-500", "Room, activity, 500 lines", guest, many(500, "Hoa", now)),
  ];
}
