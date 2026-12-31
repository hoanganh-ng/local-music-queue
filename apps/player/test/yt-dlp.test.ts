import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseVideoId, type VideoId } from "@lmq/core/domain/song.ts";
import { parseMessage } from "@lmq/protocol/connection.ts";
import { FromPlayer } from "@lmq/protocol/from-player.ts";
import { expect, test, vi } from "vitest";
import { lookUpVideo, type RunProgram, runProgram } from "../src/yt-dlp.ts";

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
