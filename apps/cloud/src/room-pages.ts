import { commandId, entryId, playId, type RoomId, roomId } from "@lmq/core/domain/ids.ts";
import { parseVideoId } from "@lmq/core/domain/song.ts";
import { addSong } from "@lmq/core/usecases/add-song.ts";
import { castVote } from "@lmq/core/usecases/cast-vote.ts";
import { connectMember } from "@lmq/core/usecases/connect-member.ts";
import { endRoom } from "@lmq/core/usecases/end-room.ts";
import type { MemberRequest, RoomDeps } from "@lmq/core/usecases/messages.ts";
import { moveSong } from "@lmq/core/usecases/move-song.ts";
import { openVote } from "@lmq/core/usecases/open-vote.ts";
import { pauseRoom } from "@lmq/core/usecases/pause-room.ts";
import { readActivity } from "@lmq/core/usecases/read-activity.ts";
import { removeSong } from "@lmq/core/usecases/remove-song.ts";
import { resolveLink } from "@lmq/core/usecases/resolve-link.ts";
import { resumeRoom } from "@lmq/core/usecases/resume-room.ts";
import { searchSongs } from "@lmq/core/usecases/search-songs.ts";
import { setVolume } from "@lmq/core/usecases/set-volume.ts";
import { skipSong } from "@lmq/core/usecases/skip-song.ts";
import { switchAutoQueue } from "@lmq/core/usecases/switch-auto-queue.ts";
import { CLOSED, parseMessage } from "@lmq/protocol/connection.ts";
import { FromPage } from "@lmq/protocol/from-page.ts";
import type { PageIdentity } from "./player-identity.ts";
import { type PageSocket, type RoomSockets, tooBig } from "./room-sockets.ts";
import { keyedHash } from "./session.ts";
import { wantedSong } from "./wanted-song.ts";

type PlaybackOrVote = Extract<
  FromPage,
  { type: "skip-song" | "pause-room" | "resume-room" | "set-volume" | "open-vote" | "cast-vote" }
>;
type QueueMessage = Exclude<FromPage, PlaybackOrVote | { type: "read-activity" }>;

export async function openPage(
  sockets: RoomSockets,
  deps: RoomDeps,
  identity: PageIdentity,
  room: RoomId,
  key: string,
): Promise<Response> {
  // Worked out first: a wait after accepting would let another event's view arrive before welcome.
  const who = await keyedHash("who", identity.profile.id, key);
  const { client, server, page } = sockets.acceptPage(identity.profile, identity.expiresAt);
  server.serializeAttachment(page);
  sockets.tellPage(server, {
    type: "welcome",
    who,
    expiresAt: identity.expiresAt,
    now: Date.now(),
  });
  const connected = await connectMember(deps, {
    room,
    profile: identity.profile,
    isDeliberate: identity.deliberate,
  });
  if (!connected.ok) {
    refusePage(sockets, server, connected.reason);
    return new Response(null, { status: 101, webSocket: client });
  }
  sockets.tellPage(server, connected.shown);
  // The activity waits until the room is awake, and the page then connects again.
  if (connected.shown.type === "sleeping") {
    return new Response(null, { status: 101, webSocket: client });
  }
  const activity = await readActivity(deps, {
    room,
    person: identity.profile.id,
    before: null,
  });
  if (!activity.ok) {
    refusePage(sockets, server, activity.reason);
    return new Response(null, { status: 101, webSocket: client });
  }
  sockets.tellPage(server, {
    type: "activity",
    before: null,
    lines: activity.lines,
    hasOlder: activity.hasOlder,
  });
  if (connected.results !== null) {
    sockets.tellPage(server, {
      type: "results",
      lookup: connected.results.lookup,
      videos: connected.results.videos,
    });
  }
  return new Response(null, { status: 101, webSocket: client });
}

export async function onPageMessage(
  sockets: RoomSockets,
  deps: RoomDeps,
  socket: WebSocket,
  page: PageSocket,
  room: RoomId,
  data: string | ArrayBuffer,
): Promise<void> {
  if (Date.now() >= page.expiresAt) {
    socket.close(CLOSED.sessionOver, "session-over");
    return;
  }
  if (typeof data !== "string" || tooBig(data)) {
    socket.close(CLOSED.badMessage, "bad-message");
    return;
  }
  const message = parseMessage(FromPage, data);
  if (message === null) {
    socket.close(CLOSED.badMessage, "bad-message");
    return;
  }
  if (message.type === "read-activity") {
    await readOlder(sockets, deps, socket, page, room, message.before);
    return;
  }
  const from: MemberRequest = {
    room,
    person: page.profile.id,
    connection: page.connection,
    command: commandId(message.command),
    turn: message.turn,
  };
  if (isPlaybackOrVote(message)) {
    await playbackOrVote(sockets, deps, socket, from, message);
    return;
  }
  await queueMessage(sockets, deps, socket, from, message);
}

function isPlaybackOrVote(message: FromPage): message is PlaybackOrVote {
  return (
    message.type === "skip-song" ||
    message.type === "pause-room" ||
    message.type === "resume-room" ||
    message.type === "set-volume" ||
    message.type === "open-vote" ||
    message.type === "cast-vote"
  );
}

async function queueMessage(
  sockets: RoomSockets,
  deps: RoomDeps,
  socket: WebSocket,
  from: MemberRequest,
  message: QueueMessage,
): Promise<void> {
  if (message.type === "find") await find(sockets, deps, socket, from, message.text);
  else if (message.type === "add-song") {
    await add(sockets, deps, socket, from, message.lookup, message.videoId);
  } else if (message.type === "remove-song") {
    answer(sockets, socket, from.command, await removeSong(deps, from, entryId(message.entry)));
  } else if (message.type === "move-song") {
    answer(
      sockets,
      socket,
      from.command,
      await moveSong(deps, from, entryId(message.entry), message.toIndex),
    );
  } else if (message.type === "switch-auto-queue") {
    answer(sockets, socket, from.command, await switchAutoQueue(deps, from, message.isOn));
  } else await end(sockets, socket, from, deps);
}

async function playbackOrVote(
  sockets: RoomSockets,
  deps: RoomDeps,
  socket: WebSocket,
  from: MemberRequest,
  message: PlaybackOrVote,
): Promise<void> {
  if (message.type === "skip-song") {
    answer(sockets, socket, from.command, await skipSong(deps, from, playId(message.play)));
  } else if (message.type === "pause-room") {
    const seen = message.play === null ? null : playId(message.play);
    answer(sockets, socket, from.command, await pauseRoom(deps, from, seen));
  } else if (message.type === "resume-room") {
    const seen = message.play === null ? null : playId(message.play);
    answer(sockets, socket, from.command, await resumeRoom(deps, from, seen));
  } else if (message.type === "set-volume") {
    answer(sockets, socket, from.command, await setVolume(deps, from, message.percent));
  } else if (message.type === "open-vote") {
    answer(sockets, socket, from.command, await openVote(deps, from, playId(message.play)));
  } else {
    answer(
      sockets,
      socket,
      from.command,
      await castVote(deps, from, playId(message.play), message.choice),
    );
  }
}

export function roomIdFromPage(request: Request): RoomId | null {
  const match = /^\/api\/rooms\/([^/]+)\/page$/.exec(new URL(request.url).pathname);
  return match === null ? null : roomId(decodeURIComponent(match[1] ?? ""));
}

async function find(
  sockets: RoomSockets,
  deps: RoomDeps,
  socket: WebSocket,
  from: MemberRequest,
  text: string,
): Promise<void> {
  const wanted = wantedSong(text);
  if (wanted.kind === "nothing") {
    answer(sockets, socket, from.command, { ok: false, reason: "try-again" });
    return;
  }
  if (wanted.kind === "not-a-video-link") {
    answer(sockets, socket, from.command, { ok: false, reason: "not-a-video-link" });
    return;
  }
  if (wanted.kind === "video") {
    answer(sockets, socket, from.command, await resolveLink(deps, from, wanted.videoId));
    return;
  }
  answer(sockets, socket, from.command, await searchSongs(deps, from, wanted.text));
}

async function add(
  sockets: RoomSockets,
  deps: RoomDeps,
  socket: WebSocket,
  from: MemberRequest,
  lookup: string,
  rawVideoId: string,
): Promise<void> {
  const videoId = parseVideoId(rawVideoId);
  if (videoId === null) {
    socket.close(CLOSED.badMessage, "bad-message");
    return;
  }
  answer(
    sockets,
    socket,
    from.command,
    await addSong(deps, from, { lookup: commandId(lookup), videoId }),
  );
}

async function end(
  sockets: RoomSockets,
  socket: WebSocket,
  from: MemberRequest,
  deps: RoomDeps,
): Promise<void> {
  const result = await endRoom(deps, from);
  // room-ended is the last message and settles this action, including the owner's own end.
  if (result.ok) return;
  answer(sockets, socket, from.command, result);
}

function answer(
  sockets: RoomSockets,
  socket: WebSocket,
  command: string,
  result: { ok: true } | { ok: false; reason: string },
): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  sockets.tellPage(socket, {
    type: "answer",
    command,
    refused: result.ok ? null : result.reason,
  });
}

async function readOlder(
  sockets: RoomSockets,
  deps: RoomDeps,
  socket: WebSocket,
  page: PageSocket,
  room: RoomId,
  before: number,
): Promise<void> {
  const activity = await readActivity(deps, { room, person: page.profile.id, before });
  if (!activity.ok) {
    refusePage(sockets, socket, activity.reason);
    return;
  }
  sockets.tellPage(socket, {
    type: "activity",
    before,
    lines: activity.lines,
    hasOlder: activity.hasOlder,
  });
}

function refusePage(sockets: RoomSockets, socket: WebSocket, reason: string): void {
  if (reason === "room-sleeping") return; // it has been sent what it shows now
  if (reason === "room-ended") {
    sockets.tellPage(socket, { type: "room-ended" });
    socket.close(CLOSED.roomEnded, "room-ended");
    return;
  }
  socket.close(CLOSED.notAMember, "not-a-member");
}
