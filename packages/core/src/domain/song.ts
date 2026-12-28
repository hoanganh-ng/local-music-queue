import { type Outcome, refuse } from "./outcome.ts";

declare const videoIdBrand: unique symbol;
export type VideoId = string & { readonly [videoIdBrand]: true };

export function parseVideoId(text: string): VideoId | null {
  return /^[A-Za-z0-9_-]{11}$/.test(text) ? (text as VideoId) : null;
}

export type Song = {
  readonly videoId: VideoId;
  readonly title: string;
  readonly channel: string;
  readonly durationSeconds: number | null;
};

export type FoundVideo = Song & { readonly isLive: boolean };

export function toSong(video: FoundVideo): Outcome<"live-stream", { readonly song: Song }> {
  if (video.isLive) {
    return refuse("live-stream");
  }

  const { videoId, title, channel, durationSeconds } = video;
  return { ok: true, song: { videoId, title, channel, durationSeconds } };
}
