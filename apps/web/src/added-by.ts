import type { SongView } from "@lmq/core/usecases/room-view.ts";

/** The channel and who added the song, as the current song and the queue both say it. */
export function channelAndWho({ song, addedBy, isMine }: SongView): string {
  if (addedBy === null) return `${song.channel}, picked automatically`;
  return `${song.channel}, added by ${isMine ? "you" : addedBy}`;
}
