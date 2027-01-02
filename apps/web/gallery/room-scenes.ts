import type { FromPage } from "@lmq/protocol/from-page.ts";
import { activityScenes } from "./activity-scenes.ts";
import { frameScenes } from "./frame-scenes.ts";
import type { Scene } from "./scenes.ts";

/** The moment every Room scene is looked at, so that two pictures of one scene look the same. */
export const sceneNow = 1_800_000_000_000;

function video(videoId: string, title: string, channel: string, durationSeconds: number) {
  return { videoId, title, channel, durationSeconds };
}

const uptown = video("OPf0YbXqDm0", "Uptown Funk", "Mark Ronson", 271);
const shape = video("JGwWNGJdvx8", "Shape of You", "Ed Sheeran", 264);
const gangnam = video("9bZkp7q19f0", "Gangnam Style", "PSY", 253);
const numb = video("kXYiU_JCYtU", "Numb", "Linkin Park", 187);
const hello = video("YQHsXMglC9A", "Hello", "Adele", 367);
const bohemian = video(
  "fJ9rUzIMcZQ",
  "Bohemian Rhapsody (Official Video Remastered)",
  "Queen Official",
  359,
);
const found = [
  bohemian,
  video("hTWKbfoikeg", "Smells Like Teen Spirit (Official Music Video)", "Nirvana", 279),
  video("kJQP7kiw5Fk", "Despacito ft. Daddy Yankee", "Luis Fonsi", 282),
].map((each) => ({ ...each, isLive: false }));

function entry(song: ReturnType<typeof video>, addedBy: string | null, isMine = false) {
  return { entry: song.videoId, song, addedBy, isMine, canRemove: false };
}

function playing(song: ReturnType<typeof video>, seconds = 108) {
  const times = { positionSeconds: 0, measuredAt: sceneNow - seconds * 1000 };
  return { ...entry(song, "Lan"), play: "play-1", isStarting: seconds === 0, ...times };
}

/** A song the reader of the scene may remove. */
const mayGo = <Song extends { canRemove: boolean }>(each: Song) => ({ ...each, canRemove: true });

const waiting = [
  entry(shape, "Minh"),
  mayGo(entry(gangnam, "Lan", true)),
  entry(numb, "Tom"),
  entry(hello, "Lan"),
];

const guest = {
  code: "K7PX4M",
  role: "guest",
  actions: ["search", "add-song", "vote"],
  voteBlocked: null,
  current: playing(uptown),
  waiting,
  vote: null as object | null,
  kept: null as object | null,
  pausedBecause: null as string | null,
  volume: 70,
  isAutoQueueOn: true,
  afterQueue: "similar-songs",
  isSpeakerOnline: true,
  endsAt: null as number | null,
  ownWaiting: { count: 1, limit: 5 },
};
const owner = {
  ...guest,
  role: "owner",
  actions: [
    "search",
    "add-song",
    "remove-any-song",
    "move-song",
    "skip-directly",
    "control-playback",
    "switch-auto-queue",
    "end-room",
  ],
  waiting: waiting.map(mayGo),
};
/** The speaker was lost this moment. */
const away = { isSpeakerOnline: false, endsAt: sceneNow + 4 * 60 * 60 * 1000 };
const quiet = {
  current: null,
  waiting: [],
  ownWaiting: { count: 0, limit: 5 },
  afterQueue: "needs-a-song",
};

const long =
  "Những bản nhạc Việt Nam hay nhất mọi thời đại 🎵 tuyển chọn đặc biệt cho buổi chiều làm việc ở văn phòng, nghe mãi không chán, chất lượng cao, không quảng cáo, cập nhật liên tục mỗi tuần cho cả phòng cùng nghe";
const longSong = video("OPf0YbXqDm0", long, "Tuyển tập nhạc hay mỗi ngày cho dân văn phòng", 3723);

type Heard = NonNullable<Scene["heard"]>;

/** Answers a link with these songs, and an added song by putting it in the queue. */
const answering =
  (videos: typeof found, view: typeof guest = guest): Heard =>
  (sent: FromPage) => {
    const answer = { type: "answer", command: sent.command, refused: null };
    if (sent.type === "find") {
      return [answer, { type: "results", lookup: sent.command, videos }];
    }
    const added = [...view.waiting, entry(bohemian, "Lan", true)];
    const ownWaiting = { count: view.ownWaiting.count + 1, limit: 5 };
    return [{ type: "room", view: { ...view, waiting: added, ownWaiting } }, answer];
  };

/** Removes and moves as the room does, the new view before the answer. */
const arranging = (view: typeof guest): Heard => {
  let waiting = view.waiting;
  return (sent: FromPage) => {
    if (sent.type !== "remove-song" && sent.type !== "move-song") return [];
    const moved = waiting.find((each) => each.entry === sent.entry);
    waiting = waiting.filter((each) => each !== moved);
    if (sent.type === "move-song" && moved) waiting = waiting.toSpliced(sent.toIndex, 0, moved);
    const answer = { type: "answer", command: sent.command, refused: null };
    return [{ type: "room", view: { ...view, waiting } }, answer];
  };
};

/** Pause, resume, volume, skip and votes as the room does; everything else as `arranging`. */
const controlling = (view: typeof guest): Heard => {
  let shown: Record<string, unknown> = view;
  const arrange = arranging(view);
  return (sent: FromPage) => {
    if (sent.type === "pause-room") shown = { ...shown, pausedBecause: "owner" };
    else if (sent.type === "resume-room") shown = { ...shown, pausedBecause: null };
    else if (sent.type === "switch-auto-queue") {
      const afterQueue = sent.isOn ? "similar-songs" : "stops";
      shown = { ...shown, isAutoQueueOn: sent.isOn, afterQueue };
    } else if (sent.type === "set-volume") shown = { ...shown, volume: sent.percent };
    else if (sent.type === "skip-song") shown = { ...shown, current: null, vote: null };
    else if (sent.type === "open-vote") shown = { ...shown, vote: vote(1, 0, "skip") };
    else if (sent.type === "cast-vote") {
      const isSkip = sent.choice === "skip";
      shown = { ...shown, vote: vote(isSkip ? 3 : 2, isSkip ? 1 : 2, sent.choice) };
    } else {
      // What is arranged stays arranged in what is shown next.
      const told = arrange(sent) as { type: string; view?: { waiting?: unknown } }[];
      const waiting = told.find((each) => each.type === "room")?.view?.waiting;
      if (waiting === undefined) return told;
      shown = { ...shown, waiting };
      return [{ type: "room", view: shown }, ...told.filter((each) => each.type !== "room")];
    }
    return [
      { type: "room", view: shown },
      { type: "answer", command: sent.command, refused: null },
    ];
  };
};

/** A vote with 22 seconds left. */
function vote(skip: number, keep: number, mine: string | null = null) {
  return { closesAt: sceneNow + 22_000, totals: { skip, keep }, skipsNeeded: 3, mine };
}

const late: Heard = (sent) => [
  { type: "room", view: { ...guest, vote: vote(2, 1) } },
  { type: "answer", command: sent.command, refused: "vote-running" },
];

const over: Heard = (sent) => [{ type: "answer", command: sent.command, refused: "stale-play" }];

const tooLate: Heard = (sent) => [
  { type: "answer", command: sent.command, refused: "not-waiting" },
];

const refusing: Heard = (sent) => [
  { type: "answer", command: sent.command, refused: "not-a-video-link" },
];

type Room = Partial<Omit<Scene, "id" | "name" | "view">>;

function scene(id: string, name: string, view: object, more: Room = {}): Scene {
  const cloud = { "POST /api/join": [200, { room: "room-1" }] as const };
  return { id, name, view, cloud, path: "/r/K7PX4M", isHeld: true, ...more };
}

const link = { typed: ["Add a song", "https://youtu.be/fJ9rUzIMcZQ"], press: "Search" } as const;
const asking = { ...link, heard: answering(found) };
const search = { ...link, typed: ["Add a song", "nhạc trẻ"] } as const;
/** As many as a search shows, every other one with a long Vietnamese title. */
const ten = [
  ...found,
  ...[
    video("dQw4w9WgXcQ", "Nơi Này Có Anh | Official Music Video | Sơn Tùng M-TP", "Sơn Tùng", 280),
    shape,
    video("60ItHLz5WEA", "Hãy Trao Cho Anh ft. Snoop Dogg | Sơn Tùng M-TP", "Sơn Tùng", 245),
    gangnam,
    video("OPf0YbXqDm0", long, "Tuyển tập nhạc hay mỗi ngày cho dân văn phòng", 3723),
    numb,
    video("hLQl3WQQoQ0", "Ở Trọ Trần Gian, những ca khúc Trịnh Công Sơn hay nhất", "Ánh", 3900),
  ].map((each) => ({ ...each, isLive: false })),
];
const full = { ...guest, ownWaiting: { count: 5, limit: 5 } };
const failed = { ...guest, current: null, pausedBecause: "failures" };
const failedOwner = { ...owner, current: null, pausedBecause: "failures" };
const longView = {
  ...guest,
  current: playing(longSong),
  waiting: [entry(longSong, "Minh"), { ...entry(longSong, "Tom"), entry: "again" }],
};

/** Paused part of the way through a song. */
const still = { pausedBecause: "owner", current: { ...playing(uptown), positionSeconds: 108 } };
const paused = { ...owner, ...still };
const stopped = { current: null, pausedBecause: "owner" };
const longOwner = {
  ...owner,
  current: playing(longSong),
  waiting: [
    mayGo(entry(longSong, "Minh")),
    { ...mayGo(entry(longSong, "Tom")), entry: "again" },
    mayGo(entry(numb, "Tom")),
    { ...mayGo(entry(longSong, "Lan", true)), entry: "third" },
  ],
};

const voting = { ...guest, vote: vote(2, 1, "skip") };
const ownerVoting = { ...owner, vote: vote(2, 1) };
const keptSong = { kept: { skip: 1, keep: 3 } };
const kept = { ...guest, ...keptSong, voteBlocked: "already-kept" };
const few = { ...guest, voteBlocked: "too-few-guests" };

const voteScenes: readonly Scene[] = [
  scene("room-vote-offer", "Room, Vote to skip in focus", guest, {
    heard: controlling(guest),
    focus: "Vote to skip",
  }),
  scene("room-vote-late", "Room, vote started by someone else", guest, {
    heard: late,
    press: "Vote to skip",
  }),
  scene("room-vote", "Room, vote, guest", voting, { heard: controlling(voting) }),
  scene("room-vote-unchosen", "Room, vote, nothing chosen", { ...guest, vote: vote(2, 1) }),
  scene("room-vote-none", "Room, vote, 30 against 0", { ...guest, vote: vote(30, 0, "skip") }),
  scene("room-vote-owner", "Room, vote, owner", ownerVoting, { heard: controlling(ownerVoting) }),
  scene("room-vote-results", "Room, vote with results", voting, asking),
  scene("room-vote-long", "Room, vote on a long title", { ...longView, vote: vote(0, 30, "keep") }),
  scene("room-vote-long-warning", "Room, vote on a long title and a warning, guest", {
    ...longView,
    vote: vote(2, 1, "skip"),
    ...away,
  }),
  scene("room-vote-long-owner", "Room, vote on a long title and a warning, owner", {
    ...longOwner,
    vote: vote(30, 0),
    ...away,
  }),
  scene("room-kept", "Room, song kept", kept),
  scene("room-kept-owner", "Room, song kept, owner", { ...owner, ...keptSong }),
  scene("room-few", "Room, too few guests", few),
];

/** What can come after the queue. Without a song to go by, nothing is waiting. */
const endings: readonly (readonly [after: string, changes: object])[] = [
  ["similar-songs", {}],
  ["needs-a-song", quiet],
  ["nothing-found", { ...quiet, afterQueue: "nothing-found" }],
  ["resting", { afterQueue: "resting" }],
  ["stops", { afterQueue: "stops", isAutoQueueOn: false }],
];

const endingScenes = endings.flatMap(([after, changes]) => {
  const own = { ...owner, ...changes };
  return [
    scene(`room-after-${after}`, `Room, after the queue: ${after}`, { ...guest, ...changes }),
    scene(`room-after-${after}-owner`, `Room, after the queue: ${after}, owner`, own, {
      heard: controlling(own),
    }),
  ];
});

export const roomScenes: readonly Scene[] = [
  scene("room-guest", "Room, guest", guest, { heard: arranging(guest) }),
  scene("room-owner", "Room, owner", owner, { heard: controlling(owner) }),
  scene("room-paused", "Room, paused, guest", { ...guest, ...still }),
  scene("room-paused-owner", "Room, paused, owner", paused, { heard: controlling(paused) }),
  scene("room-paused-empty", "Room, paused, no song", { ...guest, ...stopped }),
  scene("room-paused-empty-owner", "Room, paused, no song, owner", { ...owner, ...stopped }),
  scene("room-paused-nothing", "Room, paused, nothing waiting, owner", {
    ...owner,
    ...quiet,
    pausedBecause: "owner",
  }),
  scene("room-skip-refused", "Room, skip refused", owner, { heard: over, press: "Skip" }),
  scene("room-skip-open", "Room, Skip in focus", owner, { focus: "Skip" }),
  scene("room-long-warning", "Room, long title and a warning, owner", {
    ...longOwner,
    ...away,
  }),
  scene(
    "room-long-refused",
    "Room, long title, warning and refusal, owner",
    { ...longOwner, ...away },
    { heard: over, press: "Skip" },
  ),
  scene("room-arrange-refused", "Room, remove refused", owner, {
    heard: tooLate,
    press: "Remove",
  }),
  scene("room-arrange-long", "Room, long titles, owner", longOwner, {
    heard: arranging(longOwner),
  }),
  scene("room-starting", "Room, starting", { ...guest, current: playing(uptown, 0) }),
  scene("room-results", "Room, results", guest, asking),
  scene("room-result", "Room, one result", guest, {
    ...link,
    heard: answering(found.slice(0, 1)),
  }),
  scene("room-refused-link", "Room, refused link", guest, { ...link, heard: refusing }),
  scene("room-searching", "Room, searching", guest, search),
  scene("room-ten", "Room, ten results", guest, { ...search, heard: answering(ten) }),
  scene("room-none", "Room, no results", guest, { ...search, heard: answering([]) }),
  scene("room-added", "Room, song added", guest, { ...asking, after: ["Add"] }),
  scene("room-limit", "Room, at the limit", full, asking),
  scene("room-empty", "Room, nothing playing", { ...guest, ...quiet }),
  scene("room-empty-owner", "Room, nothing playing, owner", { ...owner, ...quiet }),
  scene("room-offline", "Room, speaker offline", { ...guest, ...away }),
  scene("room-offline-owner", "Room, speaker offline, owner", {
    ...owner,
    ...away,
  }),
  scene("room-offline-waiting", "Room, songs wait for the speaker", {
    ...guest,
    ...away,
    current: null,
  }),
  scene("room-lost", "Room, connection lost", guest, { drops: true }),
  scene("room-failed", "Room, three failures", failed),
  scene("room-failed-owner", "Room, three failures, owner", failedOwner),
  scene("room-long", "Room, long titles", longView),
  ...frameScenes({ scene, guest, owner, heard: controlling(owner) }),
  ...activityScenes({ scene, guest, owner, now: sceneNow }),
  ...voteScenes,
  ...endingScenes,
];
