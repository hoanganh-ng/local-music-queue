import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseVideoId, type VideoId } from "@lmq/core/domain/song.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import { FromPlayer } from "@lmq/protocol/from-player.ts";
import { expect, test, vi } from "vitest";
import { findMix, lookUpVideo, type RunProgram, runProgram, searchVideos } from "../src/yt-dlp.ts";

const video = (id: string): VideoId => {
  const parsed = parseVideoId(id);
  if (parsed === null) throw new Error("Bad fixture video");
  return parsed;
};

const VIDEO = video("A1b2C3d4E_5");
const OPTION_LIKE = video("--abcdefghi");

const dump = (fields: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: VIDEO,
    title: "A song",
    channel: "A channel",
    duration: 12,
    live_status: "not_live",
    is_live: false,
    ...fields,
  });

function answering(stdout: string, code = 0): RunProgram {
  return async () => ({ code, stdout });
}

function foundMessage(found: NonNullable<Awaited<ReturnType<typeof lookUpVideo>>>) {
  return { type: "found" as const, lookup: "lookup-1", videos: [found] };
}

test("the exact argument list", async () => {
  let seen: readonly string[] = [];
  await lookUpVideo(async (args) => {
    seen = args;
    return { code: 1, stdout: "" };
  }, VIDEO);
  expect(seen).toEqual([
    "--ignore-config",
    "--no-playlist",
    "--skip-download",
    "--dump-json",
    "--",
    "https://www.youtube.com/watch?v=A1b2C3d4E_5",
  ]);
});

test("an ID starting with - stays after -- and inside the address", async () => {
  let seen: readonly string[] = [];
  await lookUpVideo(async (args) => {
    seen = args;
    return { code: 1, stdout: "" };
  }, OPTION_LIKE);
  expect(seen.at(-2)).toBe("--");
  expect(seen.at(-1)).toBe("https://www.youtube.com/watch?v=--abcdefghi");
  expect(seen.includes("--abcdefghi")).toBe(false);
});

test("a live stream", async () => {
  const found = await lookUpVideo(
    answering(dump({ live_status: "is_live", is_live: true, duration: null })),
    VIDEO,
  );
  expect(found).toEqual({
    videoId: VIDEO,
    title: "A song",
    channel: "A channel",
    durationSeconds: null,
    isLive: true,
  });
});

test("is_upcoming and post_live count as live", async () => {
  for (const liveStatus of ["is_upcoming", "post_live"]) {
    const found = await lookUpVideo(
      answering(dump({ live_status: liveStatus, is_live: false })),
      VIDEO,
    );
    expect(found?.isLive).toBe(true);
  }
});

test("missing duration", async () => {
  const body = JSON.parse(dump()) as Record<string, unknown>;
  delete body.duration;
  const found = await lookUpVideo(answering(JSON.stringify(body)), VIDEO);
  expect(found?.durationSeconds).toBeNull();
});

test("broken JSON, exit code 1 and a hanging program give null", async () => {
  expect(await lookUpVideo(answering("{"), VIDEO)).toBeNull();
  expect(await lookUpVideo(answering(dump(), 1), VIDEO)).toBeNull();
  const hanging = runProgram(process.execPath, 200);
  const started = Date.now();
  expect(await lookUpVideo(() => hanging(["-e", "setInterval(() => {}, 1000)"]), VIDEO)).toBeNull();
  expect(Date.now() - started).toBeLessThan(5_000);
});

test("an id other than the one asked for gives null", async () => {
  expect(await lookUpVideo(answering(dump({ id: "B2c3D4e5F_6" })), VIDEO)).toBeNull();
});

test("channel falls back to uploader, then to empty", async () => {
  const withoutChannel = JSON.parse(dump()) as Record<string, unknown>;
  delete withoutChannel.channel;
  withoutChannel.uploader = "The uploader";
  expect((await lookUpVideo(answering(JSON.stringify(withoutChannel)), VIDEO))?.channel).toBe(
    "The uploader",
  );
  delete withoutChannel.uploader;
  expect((await lookUpVideo(answering(JSON.stringify(withoutChannel)), VIDEO))?.channel).toBe("");
});

test("the longest title and channel pass the protocol check", async () => {
  const title = "t".repeat(300);
  const channel = "c".repeat(300);
  const found = await lookUpVideo(answering(dump({ title, channel })), VIDEO);
  expect(found?.title).toBe(title);
  expect(found?.channel).toBe(channel);
  if (found === null) throw new Error("Expected a video");
  expect(parseMessage(FromPlayer, JSON.stringify(foundMessage(found)))).toEqual(
    foundMessage(found),
  );
});

test("characters outside the basic plane cut at 300 pass the protocol check", async () => {
  const title = `${"t".repeat(299)}🎵extra`;
  const channel = `${"c".repeat(299)}🎵extra`;
  const found = await lookUpVideo(answering(dump({ title, channel })), VIDEO);
  expect(found?.title).toBe("t".repeat(299));
  expect(found?.channel).toBe("c".repeat(299));
  expect(found?.title.length).toBeLessThanOrEqual(300);
  expect(found?.channel.length).toBeLessThanOrEqual(300);
  if (found === null) throw new Error("Expected a video");
  expect(parseMessage(FromPlayer, JSON.stringify(foundMessage(found)))).toEqual(
    foundMessage(found),
  );
});

test("a duration that is not a whole number passes the protocol check", async () => {
  const found = await lookUpVideo(answering(dump({ duration: 12.5 })), VIDEO);
  expect(found?.durationSeconds).toBe(12.5);
  if (found === null) throw new Error("Expected a video");
  expect(parseMessage(FromPlayer, JSON.stringify(foundMessage(found)))).toEqual(
    foundMessage(found),
  );
});

test("runProgram starts a program with an argument list and keeps its output", async () => {
  const run = runProgram(process.execPath, 2_000);
  const result = await run([
    "-e",
    "process.stdout.write(process.argv.slice(1).join('|'))",
    "one two",
    "$(echo hi)",
  ]);
  expect(result.code).toBe(0);
  expect(result.stdout).toBe("one two|$(echo hi)");
});

test("runProgram kills a hanging program after the given limit", async () => {
  const run = runProgram(process.execPath, 200);
  const started = Date.now();
  const result = await run(["-e", "setInterval(() => {}, 1000)"]);
  expect(result.code).not.toBe(0);
  expect(Date.now() - started).toBeLessThan(5_000);
});

test("runProgram limits the output it keeps", async () => {
  const run = runProgram(process.execPath, 2_000, 16);
  const result = await run(["-e", "process.stdout.write('x'.repeat(100))"]);
  expect(result.stdout.length).toBeLessThanOrEqual(16);
  expect(result.code).not.toBe(0);
});

test("a program that ignores the request to stop is killed, with the program it started", async () => {
  const folder = await mkdtemp(join(tmpdir(), "lmq-"));
  const file = join(folder, "pids");
  const inner = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)";
  const outer = `const { spawn } = require("node:child_process");
    const child = spawn(process.execPath, ["-e", ${JSON.stringify(inner)}], { stdio: "inherit" });
    require("node:fs").writeFileSync(process.argv[1], process.pid + " " + child.pid);
    ${inner}`;
  const started = Date.now();
  const result = await runProgram(process.execPath, 1_000)(["-e", outer, file]);
  expect(result).toEqual({ code: 1, stdout: "" });
  expect(Date.now() - started).toBeLessThan(2_000);
  const pids = (await readFile(file, "utf8")).split(" ").map(Number);
  expect(pids).toHaveLength(2);
  await vi.waitFor(() => expect(pids.filter(isRunning)).toEqual([]), 5_000);
});

test("a program that cannot be started counts as failed", async () => {
  expect(await runProgram("/nowhere/yt-dlp")([])).toEqual({ code: 1, stdout: "" });
});

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const OTHER = video("B2c3D4e5F_6");

function searchDump(id: string, fields: Record<string, unknown> = {}) {
  return JSON.stringify({
    id,
    title: "A song",
    channel: "A channel",
    duration: 12,
    live_status: null,
    ...fields,
  });
}

test("a search passes its words as one argument after --", async () => {
  let seen: readonly string[] = [];
  await searchVideos(async (args) => {
    seen = args;
    return { code: 1, stdout: "" };
  }, "-v --exec x");
  expect(seen).toEqual([
    "--ignore-config",
    "--flat-playlist",
    "--skip-download",
    "--dump-json",
    "--",
    "ytsearch15:-v --exec x",
  ]);
});

test("a channel, a broken line and a repeated video are left out of a search", async () => {
  const stdout = [
    JSON.stringify({
      id: "UClyA28-01x4z60eWQ2kiNbA",
      ie_key: "YoutubeTab",
      title: "A channel",
    }),
    searchDump(VIDEO),
    "{",
    searchDump(VIDEO),
    searchDump(OTHER),
  ].join("\n");
  expect(await searchVideos(answering(stdout), "a song")).toEqual([
    {
      videoId: VIDEO,
      title: "A song",
      channel: "A channel",
      durationSeconds: 12,
      isLive: false,
    },
    {
      videoId: OTHER,
      title: "A song",
      channel: "A channel",
      durationSeconds: 12,
      isLive: false,
    },
  ]);
});

test("a search result without a live status is not live", async () => {
  const without = JSON.parse(searchDump(VIDEO)) as Record<string, unknown>;
  delete without.is_live;
  expect((await searchVideos(answering(JSON.stringify(without)), "a"))?.[0]?.isLive).toBe(false);
  expect(
    (await searchVideos(answering(searchDump(VIDEO, { live_status: null })), "a"))?.[0]?.isLive,
  ).toBe(false);
  expect(
    (await searchVideos(answering(searchDump(VIDEO, { is_live: true })), "a"))?.[0]?.isLive,
  ).toBe(true);
});

test("a search that finds nothing is empty, one that fails is null", async () => {
  expect(await searchVideos(answering(""), "a")).toEqual([]);
  expect(await searchVideos(answering("", 1), "a")).toBeNull();
});

test("fifteen longest results stay under the cloud's message limit", async () => {
  const title = "ắ".repeat(300);
  const channel = "ắ".repeat(300);
  const stdout = Array.from({ length: 15 }, (_, i) =>
    searchDump(`Vid${String(i).padStart(8, "0")}`, { title, channel }),
  ).join("\n");
  const videos = await searchVideos(answering(stdout), "a");
  expect(videos).toHaveLength(15);
  const message = { type: "found" as const, lookup: "lookup-1", videos };
  expect(new TextEncoder().encode(JSON.stringify(message)).length).toBeLessThan(32 * 1024);
  expect(parseMessage(FromPlayer, JSON.stringify(message))).toEqual(message);
});

test("a link lookup without any live status is still refused", async () => {
  const body = JSON.parse(dump()) as Record<string, unknown>;
  delete body.live_status;
  delete body.is_live;
  expect(await lookUpVideo(answering(JSON.stringify(body)), VIDEO)).toBeNull();
});

function mixId(index: number): string {
  return `Mix${String(index).padStart(8, "0")}`;
}

function mixDump(id: string, fields: Record<string, unknown> = {}) {
  return searchDump(id, fields);
}

function mixSong(id: string, fields: Record<string, unknown> = {}) {
  const parsed = parseVideoId(id);
  if (parsed === null) throw new Error("Bad fixture video");
  return {
    videoId: parsed,
    title: "A song",
    channel: "A channel",
    durationSeconds: 12,
    isLive: false,
    ...fields,
  };
}

function utf8Bytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

test("asks for the mix of one song, with these arguments", async () => {
  let seen: readonly string[] = [];
  await findMix(async (args) => {
    seen = args;
    return { code: 1, stdout: "" };
  }, VIDEO);
  expect(seen).toEqual([
    "--ignore-config",
    "--flat-playlist",
    "--skip-download",
    "--playlist-items",
    "1:100",
    "--dump-json",
    "--",
    "https://www.youtube.com/watch?v=A1b2C3d4E_5&list=RDA1b2C3d4E_5",
  ]);
});

test("gives each song of a mix once, and at most 60", async () => {
  const unique = Array.from({ length: 70 }, (_, i) => mixId(i));
  const repeated = unique.slice(0, 30);
  const stdout = [...unique, ...repeated].map((id) => mixDump(id)).join("\n");
  const found = await findMix(answering(stdout), VIDEO);
  expect(found).toEqual(unique.slice(0, 60).map((id) => mixSong(id)));
});

test("leaves out the last songs of a mix that would be too big to send", async () => {
  const title = "ế".repeat(300);
  const stdout = Array.from({ length: 60 }, (_, i) => mixDump(mixId(i), { title })).join("\n");
  const found = await findMix(answering(stdout), VIDEO);
  if (found === null) throw new Error("Expected a mix");
  const songs = Array.from({ length: 60 }, (_, i) => mixSong(mixId(i), { title }));
  const kept: typeof songs = [];
  for (const song of songs) {
    const next = [...kept, song];
    if (utf8Bytes(next) > 24_000) break;
    kept.push(song);
  }
  expect(kept.length).toBeGreaterThan(0);
  expect(kept.length).toBeLessThan(60);
  expect(found).toEqual(kept);
  expect(utf8Bytes(found)).toBeLessThanOrEqual(24_000);
  const message = { type: "found" as const, lookup: "lookup-1", videos: found };
  expect(utf8Bytes(message)).toBeLessThan(32 * 1024);
  expect(parseMessage(FromPlayer, JSON.stringify(message))).toEqual(message);
});

test("a mix that cannot be read is null", async () => {
  expect(await findMix(answering("", 1), VIDEO)).toBeNull();
  expect(await findMix(async () => Promise.reject(new Error("Broken")), VIDEO)).toBeNull();
});

test("a command can be given longer than the runner's usual limit", async () => {
  const run = runProgram(process.execPath, 1);
  expect(await run(["-e", "process.stdout.write('ok')"], 5_000)).toEqual({ code: 0, stdout: "ok" });
});
