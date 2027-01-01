import { spawn } from "node:child_process";
import { MIX_FROM_PLAYER, RESULTS_FROM_PLAYER } from "@lmq/core/domain/limits.ts";
import { type FoundVideo, parseVideoId, type VideoId } from "@lmq/core/domain/song.ts";
import * as v from "valibot";

const LOOKUP_LIMIT_MS = 12_000;
const CLEAN_UP_MS = 2_000;
// dump-json for one video includes every format, so the cap is large but finite.
const OUTPUT_LIMIT = 16_777_216;
const TEXT_LIMIT = 300;
// The cloud closes the connection above 32 KB; 24,000 leaves room for the rest of the message.
const MIX_BYTES = 24_000;
const LIVE = new Set(["is_live", "is_upcoming", "post_live"]);

const dumpShape = v.object({
  id: v.string(),
  title: v.string(),
  channel: v.optional(v.nullable(v.string())),
  uploader: v.optional(v.nullable(v.string())),
  duration: v.optional(
    v.nullable(v.pipe(v.number(), v.minValue(0), v.maxValue(Number.MAX_SAFE_INTEGER))),
  ),
  live_status: v.optional(v.nullable(v.string())),
  is_live: v.optional(v.nullable(v.boolean())),
});

export type RunProgram = (
  args: readonly string[],
  limitMs?: number,
) => Promise<{ code: number; stdout: string }>;

export async function lookUpVideo(run: RunProgram, videoId: VideoId): Promise<FoundVideo | null> {
  const result = await run([
    "--ignore-config",
    "--no-playlist",
    "--skip-download",
    "--dump-json",
    "--",
    `https://www.youtube.com/watch?v=${videoId}`,
  ]).catch(() => null);
  if (result === null || result.code !== 0) return null;
  return readDump(result.stdout, videoId);
}

export async function searchVideos(run: RunProgram, text: string): Promise<FoundVideo[] | null> {
  const result = await run([
    "--ignore-config",
    "--flat-playlist",
    "--skip-download",
    "--dump-json",
    "--",
    `ytsearch${RESULTS_FROM_PLAYER}:${text}`,
  ]).catch(() => null);
  if (result === null || result.code !== 0) return null;
  return readVideos(result.stdout, RESULTS_FROM_PLAYER);
}

export async function findMix(run: RunProgram, seed: VideoId): Promise<FoundVideo[] | null> {
  const result = await run([
    "--ignore-config",
    "--flat-playlist",
    "--skip-download",
    "--playlist-items",
    "1:100",
    "--dump-json",
    "--",
    `https://www.youtube.com/watch?v=${seed}&list=RD${seed}`,
  ]).catch(() => null);
  if (result === null || result.code !== 0) return null;
  return fitMix(readVideos(result.stdout, MIX_FROM_PLAYER));
}

export function runProgram(
  program: string,
  limitMs = LOOKUP_LIMIT_MS,
  outputLimit = OUTPUT_LIMIT,
): RunProgram {
  return (args, timeout = limitMs) => startProgram(program, args, timeout, outputLimit);
}

function readDump(stdout: string, videoId: VideoId): FoundVideo | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  // A pasted link must say whether it is live; a search treats a missing status as not live.
  return foundFromDump(parsed, videoId, true);
}

function readVideos(stdout: string, limit: number): FoundVideo[] {
  const videos: FoundVideo[] = [];
  const seen = new Set<string>();
  for (const line of stdout.split("\n")) {
    if (line === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const found = foundFromDump(parsed, null, false);
    if (found === null || seen.has(found.videoId)) continue;
    seen.add(found.videoId);
    videos.push(found);
    if (videos.length === limit) break;
  }
  return videos;
}

function fitMix(videos: FoundVideo[]): FoundVideo[] {
  const kept = [...videos];
  while (kept.length > 0 && utf8Bytes(JSON.stringify(kept)) > MIX_BYTES) kept.pop();
  return kept;
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

function foundFromDump(
  parsed: unknown,
  videoId: VideoId | null,
  mustSayLive: boolean,
): FoundVideo | null {
  const dump = v.safeParse(dumpShape, parsed);
  if (!dump.success) return null;
  const { id, title, duration, live_status: liveStatus, is_live: isLiveFlag } = dump.output;
  const parsedId = parseVideoId(id);
  if (parsedId === null || (videoId !== null && parsedId !== videoId)) return null;
  if (mustSayLive && liveStatus == null && isLiveFlag == null) return null;
  return {
    videoId: parsedId,
    title: cut(title),
    channel: cut(channelOf(dump.output)),
    durationSeconds: duration ?? null,
    isLive: LIVE.has(liveStatus ?? "") || isLiveFlag === true,
  };
}

function channelOf(dump: v.InferOutput<typeof dumpShape>): string {
  if (typeof dump.channel === "string") return dump.channel;
  if (typeof dump.uploader === "string") return dump.uploader;
  return "";
}

function cut(text: string): string {
  if (text.length <= TEXT_LIMIT) return text;
  // The protocol counts UTF-16 units, and a split emoji would still be sent.
  for (const { index, segment } of new Intl.Segmenter().segment(text)) {
    if (index + segment.length > TEXT_LIMIT) return text.slice(0, index);
  }
  return text;
}

function startProgram(
  program: string,
  args: readonly string[],
  limitMs: number,
  outputLimit: number,
): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    // yt-dlp unpacks itself and runs as a second process. A group of its own lets both be stopped.
    const child = spawn(program, [...args], {
      shell: false,
      detached: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const kept: Buffer[] = [];
    let size = 0;
    let isStopped = false;
    const stop = () => {
      if (isStopped) return;
      isStopped = true;
      clearTimeout(limit);
      // Asked first, because only then does it delete what it unpacked.
      signalGroup(child.pid, "SIGTERM");
      setTimeout(() => signalGroup(child.pid, "SIGKILL"), CLEAN_UP_MS);
      resolve({ code: 1, stdout: "" });
    };
    const limit = setTimeout(stop, limitMs);
    child.stdout.on("data", (chunk: Buffer) => {
      if (isStopped) return;
      size += chunk.length;
      if (size > outputLimit) stop();
      else kept.push(chunk);
    });
    child.on("error", () => {
      clearTimeout(limit);
      resolve({ code: 1, stdout: "" });
    });
    child.on("close", (code) => {
      clearTimeout(limit);
      resolve({ code: code ?? 1, stdout: Buffer.concat(kept).toString("utf8") });
    });
  });
}

function signalGroup(leader: number | undefined, signal: NodeJS.Signals): void {
  if (leader === undefined) return;
  try {
    process.kill(-leader, signal);
  } catch {
    // Every process in the group has already ended.
  }
}
