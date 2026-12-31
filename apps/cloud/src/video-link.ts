import { parseVideoId, type VideoId } from "@lmq/core/domain/song.ts";

const watchHosts = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
]);

/** Turns a pasted link into the one video it names. Playlist-only links and Shorts are refused. */
export function videoIdFromLink(text: string): VideoId | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.hostname === "youtu.be") return shortLink(url.pathname);
  if (!watchHosts.has(url.hostname) || url.pathname !== "/watch") return null;
  const values = url.searchParams.getAll("v");
  return values.length === 1 ? parseVideoId(values[0] ?? "") : null;
}

function shortLink(path: string): VideoId | null {
  if (!path.startsWith("/") || path.includes("/", 1)) return null;
  return parseVideoId(path.slice(1));
}
