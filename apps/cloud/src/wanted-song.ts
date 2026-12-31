import type { VideoId } from "@lmq/core/domain/song.ts";
import { videoIdFromLink, watchHosts } from "./video-link.ts";

export type WantedSong =
  | { kind: "video"; videoId: VideoId }
  | { kind: "words"; text: string }
  | { kind: "not-a-video-link" }
  | { kind: "nothing" };

/** Turns typed text into a video, words to search, a refused link, or nothing. */
export function wantedSong(text: string): WantedSong {
  const cleaned = text
    .replace(/\p{Cc}/gu, " ")
    .replace(/ +/g, " ")
    .trim();
  if (cleaned === "") return { kind: "nothing" };
  if (!cleaned.includes(" ") && looksLikeLink(cleaned)) {
    const videoId = videoIdFromLink(cleaned);
    return videoId === null ? { kind: "not-a-video-link" } : { kind: "video", videoId };
  }
  return { kind: "words", text: cleaned };
}

function looksLikeLink(text: string): boolean {
  if (text.includes("://")) return true;
  const host = text.split(/[/?#]/, 1)[0]?.toLowerCase() ?? "";
  return host === "youtu.be" || watchHosts.has(host);
}
