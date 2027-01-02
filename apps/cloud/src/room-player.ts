import { commandId, playId, type RoomId } from "@lmq/core/domain/ids.ts";
import type { Seen } from "@lmq/core/domain/open-rooms.ts";
import { parseVideoId } from "@lmq/core/domain/song.ts";
import { connectPlayer, type HeldPlay } from "@lmq/core/usecases/connect-player.ts";
import type { PlayerSource, RoomDeps } from "@lmq/core/usecases/messages.ts";
import { receiveLookup } from "@lmq/core/usecases/receive-lookup.ts";
import { reportEnded } from "@lmq/core/usecases/report-ended.ts";
import { reportFailed } from "@lmq/core/usecases/report-failed.ts";
import { reportPosition } from "@lmq/core/usecases/report-position.ts";
import { reportStarted } from "@lmq/core/usecases/report-started.ts";
import { CLOSED, parseMessage } from "@lmq/protocol/connection.ts";
import { FromPlayer } from "@lmq/protocol/from-player.ts";
import type { RoomPlayerIdentity } from "./player-identity.ts";
import { type PlayerSocket, type RoomSockets, tooBig } from "./room-sockets.ts";

export function openPlayer(
  sockets: RoomSockets,
  identity: RoomPlayerIdentity,
  room: Seen | null,
): Response {
  const { player, pairing } = identity;
  const { client, server, held } = sockets.acceptPlayer(player, pairing, room?.turn ?? 1);
  server.serializeAttachment(held);
  if (room === null) {
    sockets.tellPlayer(server, { type: "room-ended" });
    server.close(CLOSED.roomEnded, "room-ended");
    return new Response(null, { status: 101, webSocket: client });
  }
  sockets.tellPlayer(server, { type: "in-room", room: room.id });
  return new Response(null, { status: 101, webSocket: client });
}

export async function onPlayerMessage(
  sockets: RoomSockets,
  deps: RoomDeps,
  socket: WebSocket,
  held: PlayerSocket,
  room: RoomId,
  data: string | ArrayBuffer,
): Promise<void> {
  if (typeof data !== "string" || tooBig(data)) {
    socket.close(CLOSED.badMessage, "bad-message");
    return;
  }
  const message = parseMessage(FromPlayer, data);
  if (message === null) {
    socket.close(CLOSED.badMessage, "bad-message");
    return;
  }
  if (!held.hasSaidHello) {
    if (message.type === "hello") {
      await hello(sockets, deps, socket, held, room, brandedHeld(message.held));
    }
    return;
  }
  if (message.type === "hello" || message.type === "new-code") return;
  const from: PlayerSource = { room, pairing: held.pairing, connection: held.connection };
  if (message.type === "started")
    await reported(sockets, socket, message.report, () =>
      reportStarted(deps, from, playId(message.play)),
    );
  else if (message.type === "ended")
    await reported(sockets, socket, message.report, () =>
      reportEnded(deps, from, playId(message.play)),
    );
  else if (message.type === "failed")
    await reported(sockets, socket, message.report, () =>
      reportFailed(deps, from, playId(message.play), message.why),
    );
  else if (message.type === "position") {
    await reportPosition(deps, from, {
      play: playId(message.play),
      seconds: message.seconds,
      number: message.number,
    });
  } else if (message.type === "found") {
    await receiveLookup(deps, from, {
      lookup: commandId(message.lookup),
      videos: brandedVideos(message.videos),
    });
  }
}

async function hello(
  sockets: RoomSockets,
  deps: RoomDeps,
  socket: WebSocket,
  held: PlayerSocket,
  room: RoomId,
  heldPlay: HeldPlay | null,
): Promise<void> {
  const { pairing, connection, turn } = held;
  const result = await connectPlayer(deps, { room, pairing, connection, turn }, heldPlay);
  if (!result.ok) {
    refusePlayer(sockets, socket, result.reason);
    return;
  }
  sockets.markHello(socket, held);
  sockets.replaceOthers(held.player, socket);
}

async function reported(
  sockets: RoomSockets,
  socket: WebSocket,
  report: number,
  run: () => Promise<{ ok: true } | { ok: false; reason: string }>,
): Promise<void> {
  const result = await run();
  if (!result.ok) {
    refusePlayer(sockets, socket, result.reason);
    return;
  }
  sockets.tellPlayer(socket, { type: "received", report });
}

function refusePlayer(sockets: RoomSockets, socket: WebSocket, reason: string): void {
  // A player has nothing to do in a sleeping room. It waits where it is told of the next waking.
  if (reason === "room-ended" || reason === "room-sleeping") {
    sockets.tellPlayer(socket, { type: "room-ended" });
    socket.close(CLOSED.roomEnded, "room-ended");
    return;
  }
  socket.close(CLOSED.notAMember, "not-a-member");
}

function brandedHeld(held: Extract<FromPlayer, { type: "hello" }>["held"]): HeldPlay | null {
  return held === null ? null : { ...held, play: playId(held.play) };
}

function brandedVideos(videos: Extract<FromPlayer, { type: "found" }>["videos"]) {
  if (videos === null) return null;
  return videos.map((video) => {
    const videoId = parseVideoId(video.videoId);
    if (videoId === null) throw new Error("Invalid video");
    return { ...video, videoId };
  });
}
