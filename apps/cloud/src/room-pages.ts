import { commandId, entryId, type RoomId, roomId } from "@lmq/core/domain/ids.ts";
import { parseVideoId } from "@lmq/core/domain/song.ts";
import { addSong } from "@lmq/core/usecases/add-song.ts";
import { connectMember } from "@lmq/core/usecases/connect-member.ts";
import { endRoom } from "@lmq/core/usecases/end-room.ts";
import type { MemberRequest, RoomDeps } from "@lmq/core/usecases/messages.ts";
import { moveSong } from "@lmq/core/usecases/move-song.ts";
import { removeSong } from "@lmq/core/usecases/remove-song.ts";
import { resolveLink } from "@lmq/core/usecases/resolve-link.ts";
import { searchSongs } from "@lmq/core/usecases/search-songs.ts";
import { CLOSED, parseMessage } from "@lmq/protocol/connection.ts";
import { FromPage } from "@lmq/protocol/from-page.ts";
import type { PageIdentity } from "./player-identity.ts";
import { type PageSocket, type RoomSockets, tooBig } from "./room-sockets.ts";
import { keyedHash } from "./session.ts";
import { wantedSong } from "./wanted-song.ts";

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
  sockets.tellPage(server, { type: "room", view: connected.view });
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
  const from: MemberRequest = {
    room,
    person: page.profile.id,
    connection: page.connection,
    command: commandId(message.command),
  };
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
  } else await end(sockets, socket, from, deps);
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

function refusePage(sockets: RoomSockets, socket: WebSocket, reason: string): void {
  if (reason === "room-ended") {
    sockets.tellPage(socket, { type: "room-ended" });
    socket.close(CLOSED.roomEnded, "room-ended");
    return;
  }
  socket.close(CLOSED.notAMember, "not-a-member");
}
