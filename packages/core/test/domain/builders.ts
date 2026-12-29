import type { EpochMs } from "../../src/domain/ids.ts";
import { parseVideoId, type Song } from "../../src/domain/song.ts";

export const T0: EpochMs = 1_700_000_000_000;
export const SECOND: number = 1_000;
export const MINUTE: number = 60 * SECOND;
export const HOUR: number = 60 * MINUTE;

export function aSong(name: string, changes?: Partial<Song>): Song {
  let nameHash = 0;
  for (let index = 0; index < name.length; index++) {
    nameHash = (Math.imul(nameHash, 31) + name.charCodeAt(index)) >>> 0;
  }

  const videoId = parseVideoId(nameHash.toString(36).padStart(11, "0"));
  if (videoId === null) {
    throw new Error("Invalid fixture video ID");
  }

  return { videoId, title: name, channel: "Test channel", durationSeconds: 180, ...changes };
}

export function roundTrip<T>(value: T): T {
  const restored: unknown = JSON.parse(JSON.stringify(value));
  return restored as T;
}
