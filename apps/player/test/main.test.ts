import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseVideoId } from "@lmq/core/domain/song.ts";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startPlayer } from "../src/main.ts";
import { writeStandInBrowser } from "./stand-in-browser.ts";
import { type StandIn, startStandIn, until } from "./stand-in-server.ts";

const parsedVideo = parseVideoId("A1b2C3d4E_5");
if (parsedVideo === null) throw new Error("Bad fixture video");
const VIDEO = parsedVideo;

let server: StandIn | undefined;
const stops: (() => Promise<void>)[] = [];

// The machine that runs the tests may not have Xvfb.
beforeEach(async () => {
  const folder = await mkdtemp(join(tmpdir(), "lmq-screen-"));
  const screen =
    '#!/usr/bin/env node\nrequire("node:fs").writeSync(3, "7\\n");\nsetInterval(() => {}, 1000);\n';
  await writeFile(join(folder, "Xvfb"), screen, { mode: 0o755 });
  vi.stubEnv("PATH", `${folder}:${process.env.PATH}`);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const stop of stops.splice(0)) await stop();
  await server?.close();
  server = undefined;
});

async function homeWithYtDlp(name = "local-music-queue"): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "lmq-home-"));
  const folder = join(home, ".local/share", name);
  await mkdir(folder, { recursive: true });
  const binary = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
  await writeFile(join(folder, binary), "#!/bin/sh\n");
  return home;
}

const DEVELOPMENT = fileURLToPath(new URL("../src/development.ts", import.meta.url));
const limits = { profileMs: 500, pageMs: 800, earlyExitMs: 80, retryForMs: 200, closeMs: 500 };

test("the cloud is not asked before the page is ready", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const isReadyFile = join(home, "ready");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true, isReadyFile });
  const codes: number[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: (code) => {
      codes.push(code);
    },
    limits,
  });
  stops.push(() => player.stop());
  await until(() => player.browserPid() !== null && existsSync(argsFile));
  const started = Date.now();
  await until(() => Date.now() - started > limits.pageMs, 3_000);
  expect(server.sockets).toHaveLength(0);
  expect(codes).toEqual([]);
  expect(player.browserPid()).not.toBeNull();
  await writeFile(isReadyFile, "ready");
  await until(() => (server?.sockets.length ?? 0) === 1);
  expect(server.sockets).toHaveLength(1);
});

test("a page that falls silent before the connection ends the player with code 1", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const isReadyFile = join(home, "ready");
  const silentFile = join(home, "silent");
  const aliveFile = join(home, "alive.json");
  const browser = await writeStandInBrowser(home, {
    argsFile,
    openPage: true,
    isReadyFile,
    silentFile,
    aliveFile,
  });
  const codes: number[] = [];
  const printed: string[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: (text) => {
      printed.push(text);
    },
    exit: (code) => {
      codes.push(code);
    },
    limits,
  });
  stops.push(() => player.stop());
  await until(() => player.browserPid() !== null && existsSync(argsFile));
  expect(server.sockets).toHaveLength(0);
  await until(() => existsSync(aliveFile));
  expect(JSON.parse(await readFile(aliveFile, "utf8"))).toEqual({ isReady: false });
  await writeFile(silentFile, "silent");
  await until(() => codes.length === 1, 4_000);
  expect(codes).toEqual([1]);
  expect(printed).toEqual(["The player's page in the browser stopped answering."]);
  expect(server.sockets).toHaveLength(0);
});

test("a page that falls silent during a song ends the player with code 1", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const silentFile = join(home, "silent");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true, silentFile });
  const codes: number[] = [];
  const printed: string[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: (text) => {
      printed.push(text);
    },
    exit: (code) => {
      codes.push(code);
    },
    limits,
  });
  stops.push(() => player.stop());
  await until(() => player.browserPid() !== null);
  await until(() => (server?.sockets.length ?? 0) === 1);
  const socket = server.sockets[0];
  if (socket === undefined) throw new Error("No socket");
  socket.send(JSON.stringify({ type: "in-room", room: "room-1" }));
  socket.send(
    JSON.stringify({
      type: "playback",
      number: 1,
      play: { id: "play-1", videoId: VIDEO, fromSeconds: 0 },
      isPaused: false,
      volume: 100,
    }),
  );
  await until(() => socket.received.some((text) => text.includes('"type":"started"')));
  await writeFile(silentFile, "silent");
  await until(() => codes.length === 1, 4_000);
  expect(codes).toEqual([1]);
  expect(printed).toEqual(["The player's page in the browser stopped answering."]);
});

test("a problem ends with code 20 after the browser has closed", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const codes: number[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: (code) => {
      codes.push(code);
    },
    limits,
  });
  stops.push(() => player.stop());
  await until(() => player.browserPid() !== null);
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  const pid = player.browserPid();
  server.sockets[0]?.close(4005, "outdated");
  await until(() => codes.length === 1);
  expect(codes).toEqual([20]);
  expect(player.browserPid()).toBeNull();
  if (pid !== null) expect(() => process.kill(pid, 0)).toThrow();
});

test("the random part of the address appears in no output", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const printed: string[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: (text) => {
      printed.push(text);
    },
    exit: () => undefined,
    limits,
  });
  stops.push(() => player.stop());
  await until(() => player.pageAddress() !== null && player.browserPid() !== null);
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "pairing-code", code: "ABC23467", expiresAt: 1 }));
  await until(() => printed.some((line) => line.includes("ABC23467")));
  const address = player.pageAddress();
  if (address === null) throw new Error("No page");
  const token = new URL(address).pathname.split("/").filter(Boolean)[0];
  if (token === undefined) throw new Error("No token");
  expect(printed.join("\n")).toContain("ABC23467");
  expect(printed.join("\n")).not.toContain(token);
});

test("SIGINT closes the browser", { timeout: 15_000 }, async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp("local-music-queue-dev");
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const child = spawn(process.execPath, [DEVELOPMENT], {
    env: {
      ...process.env,
      HOME: home,
      MUSIC_QUEUE_ADDRESS: server.address,
      MUSIC_QUEUE_BROWSER: browser,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  stops.push(async () => {
    if (child.exitCode === null) child.kill("SIGKILL");
  });
  await until(() => existsSync(argsFile));
  // Direct start uses the default early-exit wait, which is longer than until's usual limit.
  await until(() => (server?.sockets.length ?? 0) === 1, 10_000);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as { pid: number };
  child.kill("SIGINT");
  await until(() => child.exitCode !== null);
  expect(child.exitCode).toBe(0);
  await until(() => {
    try {
      process.kill(seen.pid, 0);
      return false;
    } catch {
      return true;
    }
  });
});

async function openedPlayer(stand: { openPage?: boolean; stayUnready?: boolean } = {}) {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const isReadyFile = stand.stayUnready === true ? join(home, "ready") : undefined;
  const browser = await writeStandInBrowser(home, {
    argsFile,
    openPage: true,
    ...stand,
    ...(isReadyFile === undefined ? {} : { isReadyFile }),
  });
  const codes: number[] = [];
  const printed: string[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: (text) => {
      printed.push(text);
    },
    exit: (code) => {
      codes.push(code);
    },
    limits: { ...limits, earlyExitMs: 300 },
  });
  stops.push(() => player.stop());
  await until(() => player.browserPid() !== null);
  if (stand.openPage !== false && stand.stayUnready !== true) {
    await until(() => (server?.sockets.length ?? 0) === 1);
    server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  }
  const pid = player.browserPid();
  if (pid === null) throw new Error("No browser");
  return { player, pid, codes, printed };
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("stopping while the browser is still opening closes it, and is no failure", async () => {
  const { player, pid, codes, printed } = await openedPlayer({ stayUnready: true });
  await player.stop();
  expect(isRunning(pid)).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(codes).toEqual([]);
  expect(printed).toEqual([]);
  expect(server?.sockets).toHaveLength(0);
});

test("a browser that stops later ends the player with code 1", async () => {
  const { pid, codes, printed } = await openedPlayer();
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(codes).toEqual([]);
  process.kill(pid, "SIGKILL");
  await until(() => codes.length === 1);
  expect(codes).toEqual([1]);
  expect(printed).toEqual(["The browser stopped."]);
});

test("an unready page after the cloud was asked ends the player with code 1", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const isReadyFile = join(home, "ready");
  const aliveFile = join(home, "alive.json");
  await writeFile(isReadyFile, "ready");
  const browser = await writeStandInBrowser(home, {
    argsFile,
    openPage: true,
    isReadyFile,
    aliveFile,
  });
  const codes: number[] = [];
  const printed: string[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: (text) => {
      printed.push(text);
    },
    exit: (code) => {
      codes.push(code);
    },
    limits,
  });
  stops.push(() => player.stop());
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  await unlink(isReadyFile);
  await until(() => {
    if (!existsSync(aliveFile)) return false;
    return (JSON.parse(readFileSync(aliveFile, "utf8")) as { isReady: boolean }).isReady === false;
  });
  await until(() => codes.length === 1, 4_000);
  expect(codes).toEqual([1]);
  expect(printed).toEqual(["The player's page in the browser stopped answering."]);
});

test("a short break of the stream that recovers does not end the player", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const breakFile = join(home, "break");
  const aliveFile = join(home, "alive.json");
  const browser = await writeStandInBrowser(home, {
    argsFile,
    openPage: true,
    breakFile,
    aliveFile,
  });
  const codes: number[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: (code) => {
      codes.push(code);
    },
    limits,
  });
  stops.push(() => player.stop());
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  await writeFile(breakFile, "break");
  await until(() => !existsSync(breakFile));
  await until(() => existsSync(aliveFile));
  const started = Date.now();
  await until(() => Date.now() - started > limits.pageMs, 3_000);
  expect(codes).toEqual([]);
  expect(player.browserPid()).not.toBeNull();
  expect(server.sockets.length).toBeGreaterThanOrEqual(1);
});

test("onState is told at the start, from the page now, and not ready before the browser closes", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const isReadyFile = join(home, "ready");
  const silentFile = join(home, "silent");
  await writeFile(isReadyFile, "ready");
  const browser = await writeStandInBrowser(home, {
    argsFile,
    openPage: true,
    isReadyFile,
    silentFile,
  });
  const states: { isReady: boolean; cloud: { type: string } }[] = [];
  let browserUpWhenEnded = false;
  let browserPid: () => number | null = () => null;
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: () => undefined,
    limits,
    onState: (state) => {
      states.push(state);
      if (!state.isReady && browserPid() !== null && states.length > 1) {
        browserUpWhenEnded = true;
      }
    },
  });
  browserPid = () => player.browserPid();
  stops.push(() => player.stop());
  expect(states[0]).toEqual({ isReady: false, cloud: { type: "connecting" } });
  await until(() => (server?.sockets.length ?? 0) === 1);
  const socket = server.sockets[0];
  if (socket === undefined) throw new Error("No socket");
  socket.send(JSON.stringify({ type: "waiting" }));
  await until(() => states.some((state) => state.isReady && state.cloud.type === "paired"));
  await writeFile(silentFile, "silent");
  const address = player.pageAddress();
  if (address === null) throw new Error("No page");
  const replacement = await fetch(`${address}events`);
  expect(replacement.ok).toBe(true);
  socket.send(JSON.stringify({ type: "pairing-code", code: "ABC23467", expiresAt: 1 }));
  await until(() => states.some((state) => state.cloud.type === "pairing"));
  expect(states.filter((state) => state.cloud.type === "pairing").at(-1)).toEqual({
    isReady: false,
    cloud: { type: "pairing", code: "ABC23467" },
  });
  await replacement.body?.cancel();
  await player.stop();
  expect(states.at(-1)?.isReady).toBe(false);
  expect(browserUpWhenEnded).toBe(true);
});

test("a recovery between two looks is told", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const isReadyFile = join(home, "ready");
  const silentFile = join(home, "silent");
  await writeFile(isReadyFile, "ready");
  const browser = await writeStandInBrowser(home, {
    argsFile,
    openPage: true,
    isReadyFile,
    silentFile,
  });
  const states: { isReady: boolean; cloud: { type: string } }[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: () => undefined,
    limits: { ...limits, pageMs: 5_000 },
    onState: (state) => {
      states.push(state);
    },
  });
  stops.push(() => player.stop());
  await until(() => (server?.sockets.length ?? 0) === 1);
  const socket = server.sockets[0];
  if (socket === undefined) throw new Error("No socket");
  await writeFile(silentFile, "silent");
  const address = player.pageAddress();
  if (address === null) throw new Error("No page");
  // Replacement makes the page unready; waiting then publishes paired and not ready.
  const replacement = await fetch(`${address}events`);
  expect(replacement.ok).toBe(true);
  socket.send(JSON.stringify({ type: "waiting" }));
  await until(() => {
    const last = states.at(-1);
    return last !== undefined && last.cloud.type === "paired" && last.isReady === false;
  });
  for (let posted = 0; posted < 6; posted++) {
    const answered = await fetch(`${address}report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "alive", isReady: true }),
    });
    expect(answered.ok).toBe(true);
  }
  await until(() => states.at(-1)?.isReady === true);
  expect(states.at(-1)).toEqual({ isReady: true, cloud: { type: "paired" } });
  await replacement.body?.cancel();
  await player.stop();
  await rm(home, { recursive: true, force: true });
});

test("stopping from paired and ready tells not ready while the browser still runs", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const states: { isReady: boolean; cloud: { type: string } }[] = [];
  let pid: number | null = null;
  let sawFalseWhileBrowserUp = false;
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: () => undefined,
    limits,
    onState: (state) => {
      states.push(state);
      if (!state.isReady && pid !== null && isRunning(pid) && states.some((seen) => seen.isReady)) {
        sawFalseWhileBrowserUp = true;
      }
    },
  });
  stops.push(() => player.stop());
  await until(() => (server?.sockets.length ?? 0) === 1);
  const socket = server.sockets[0];
  if (socket === undefined) throw new Error("No socket");
  socket.send(JSON.stringify({ type: "waiting" }));
  await until(() => states.some((state) => state.isReady && state.cloud.type === "paired"));
  expect(states.at(-1)).toEqual({ isReady: true, cloud: { type: "paired" } });
  pid = player.browserPid();
  expect(pid).not.toBeNull();
  await player.stop();
  expect(states.at(-1)?.isReady).toBe(false);
  expect(sawFalseWhileBrowserUp).toBe(true);
  if (pid !== null) expect(isRunning(pid)).toBe(false);
  await rm(home, { recursive: true, force: true });
});

test("each reason ends with its own code", { timeout: 20_000 }, async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const browser = await writeStandInBrowser(home, {
    argsFile: join(home, "args.json"),
    openPage: true,
  });
  const outdated: number[] = [];
  const first = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: (code) => {
      outdated.push(code);
    },
    limits,
  });
  stops.push(() => first.stop());
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  server.sockets[0]?.close(4005, "outdated");
  await until(() => outdated.length === 1);
  expect(outdated).toEqual([20]);
  await first.stop();

  const replacedHome = await homeWithYtDlp();
  const replacedBrowser = await writeStandInBrowser(replacedHome, {
    argsFile: join(replacedHome, "args.json"),
    openPage: true,
  });
  const replaced: number[] = [];
  const socketsBeforeOlder = server.sockets.length;
  const older = await startPlayer({
    home: replacedHome,
    address: server.address,
    browser: replacedBrowser,
    print: () => undefined,
    exit: (code) => {
      replaced.push(code);
    },
    limits,
  });
  stops.push(() => older.stop());
  await until(
    () => (server?.sockets.length ?? 0) > socketsBeforeOlder && older.browserPid() !== null,
  );
  const olderSockets = server.sockets.length;
  const newer = await startPlayer({
    home: replacedHome,
    address: server.address,
    browser: replacedBrowser,
    print: () => undefined,
    exit: () => undefined,
    limits,
  });
  stops.push(() => newer.stop());
  await until(() => (server?.sockets.length ?? 0) > olderSockets);
  await until(() => replaced.length === 1);
  expect(replaced).toEqual([21]);
  await older.stop();
  await newer.stop();

  const missingBrowser: number[] = [];
  const printedBrowser: string[] = [];
  const noBrowser = await startPlayer({
    home: await homeWithYtDlp(),
    address: server.address,
    browser: "/nowhere/brave",
    print: (text) => {
      printedBrowser.push(text);
    },
    exit: (code) => {
      missingBrowser.push(code);
    },
    limits,
  });
  stops.push(() => noBrowser.stop());
  await until(() => missingBrowser.length === 1);
  expect(missingBrowser).toEqual([22]);
  expect(printedBrowser).toEqual([
    "No usable browser was found. Install Brave, or set MUSIC_QUEUE_BROWSER.",
  ]);

  const emptyPath = await mkdtemp(join(tmpdir(), "lmq-path-"));
  vi.stubEnv("PATH", emptyPath);
  const missingScreen: number[] = [];
  const printedScreen: string[] = [];
  const screenHome = await homeWithYtDlp();
  const screenBrowser = await writeStandInBrowser(screenHome, {
    argsFile: join(screenHome, "args.json"),
  });
  const noScreen = await startPlayer({
    home: screenHome,
    address: server.address,
    browser: screenBrowser,
    print: (text) => {
      printedScreen.push(text);
    },
    exit: (code) => {
      missingScreen.push(code);
    },
    limits,
  });
  stops.push(() => noScreen.stop());
  await until(() => missingScreen.length === 1);
  expect(missingScreen).toEqual([23]);
  expect(printedScreen).toEqual(["Xvfb is missing. Install the package xvfb."]);
});

test("an Xvfb that fails to start ends with code 1", async () => {
  server = await startStandIn();
  const path = await mkdtemp(join(tmpdir(), "lmq-xvfb-"));
  await writeFile(join(path, "Xvfb"), "#!/usr/bin/env node\nprocess.exit(1);\n", { mode: 0o755 });
  vi.stubEnv("PATH", path);
  const home = await homeWithYtDlp();
  const browser = await writeStandInBrowser(home, { argsFile: join(home, "args.json") });
  const codes: number[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: (code) => {
      codes.push(code);
    },
    limits,
  });
  stops.push(() => player.stop());
  await until(() => codes.length === 1);
  expect(codes).toEqual([1]);
});

test("an outdated player ends with code 20 when the holder cannot be closed", {
  timeout: 10_000,
}, async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const profile = join(home, ".local/share/local-music-queue/browser");
  const holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  stops.push(async () => {
    holder.kill("SIGKILL");
  });
  const holderPid = holder.pid;
  if (holderPid === undefined) throw new Error("No holder");
  const proc = join(home, "proc");
  const processDir = join(proc, String(holderPid));
  await mkdir(processDir, { recursive: true });
  await writeFile(
    join(processDir, "cmdline"),
    `/snap/brave/1/opt/brave.com/brave/brave --user-data-dir=${profile} --no-first-run`,
  );
  await writeFile(
    join(processDir, "cgroup"),
    "0::/user.slice/user-1000.slice/user@1000.service/app.slice/snap.brave.brave-1a2b3c4d-5e6f.scope\n",
  );
  const log = join(home, "systemctl.json");
  const stallPidFile = join(home, "systemctl.pid");
  const systemctl = join(home, "systemctl");
  await writeFile(
    systemctl,
    `#!/usr/bin/env node
import { renameSync, writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));
writeFileSync(${JSON.stringify(stallPidFile)} + ".part", String(process.pid));
renameSync(${JSON.stringify(stallPidFile)} + ".part", ${JSON.stringify(stallPidFile)});
setInterval(() => {}, 1000);
`,
  );
  await chmod(systemctl, 0o755);
  const codes: number[] = [];
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: (code) => {
      codes.push(code);
    },
    limits: { ...limits, holderMs: 300 },
    systemctl,
    proc,
  });
  stops.push(() => player.stop());
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  await mkdir(profile, { recursive: true });
  await symlink(`machine-${holderPid}`, join(profile, "SingletonLock"));
  server.sockets[0]?.close(4005, "outdated");
  await until(() => {
    if (!existsSync(stallPidFile)) return false;
    const pid = Number(readFileSync(stallPidFile, "utf8"));
    return Number.isInteger(pid) && pid > 0;
  });
  const stallPid = Number(readFileSync(stallPidFile, "utf8"));
  stops.push(async () => {
    if (!Number.isInteger(stallPid) || stallPid <= 0) return;
    try {
      process.kill(stallPid, "SIGKILL");
    } catch {
      // The deadline already ended it.
    }
  });
  await until(() => codes.length === 1, 4_000);
  expect(codes).toEqual([20]);
  await until(() => !isRunning(stallPid));
  expect(isRunning(holderPid)).toBe(true);
});

test("a page that never connects ends the player with code 1", async () => {
  const { pid, codes, printed } = await openedPlayer({ openPage: false });
  await until(() => codes.length === 1, 4_000);
  expect(codes).toEqual([1]);
  expect(printed).toEqual(["The player's page in the browser stopped answering."]);
  expect(isRunning(pid)).toBe(false);
});

test("a development copy uses a folder, profile and address of its own", {
  timeout: 15_000,
}, async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp("local-music-queue-dev");
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const child = spawn(process.execPath, [DEVELOPMENT], {
    env: {
      ...process.env,
      HOME: home,
      MUSIC_QUEUE_ADDRESS: server.address,
      MUSIC_QUEUE_BROWSER: browser,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  stops.push(async () => {
    if (child.exitCode === null) child.kill("SIGKILL");
    await rm(home, { recursive: true, force: true });
  });
  await until(() => existsSync(argsFile));
  await until(() => (server?.sockets.length ?? 0) === 1, 10_000);
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as { argv: string[] };
  expect(seen.argv[0]).toBe(
    `--user-data-dir=${join(home, ".local/share/local-music-queue-dev/browser")}`,
  );
  expect(existsSync(join(home, ".local/share/local-music-queue-dev"))).toBe(true);
  expect(existsSync(join(home, ".local/share/local-music-queue"))).toBe(false);
  expect(existsSync(join(home, "snap/brave/common/local-music-queue"))).toBe(false);
  expect(existsSync(join(home, "snap/brave/common/local-music-queue-dev"))).toBe(false);
  child.kill("SIGINT");
  await until(() => child.exitCode !== null);
  expect(child.exitCode).toBe(0);
});

test("the chosen output reaches the browser and nothing else", { timeout: 15_000 }, async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const screenEnv = join(home, "screen-env.json");
  const ytEnv = join(home, "yt-env.json");
  const folder = join(home, ".local/share/local-music-queue");
  const binary = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
  await writeFile(
    join(folder, binary),
    `#!/usr/bin/env node
const { renameSync, writeFileSync } = require("node:fs");
writeFileSync(${JSON.stringify(ytEnv)} + ".part", JSON.stringify({ pulseSink: process.env.PULSE_SINK ?? null }));
renameSync(${JSON.stringify(ytEnv)} + ".part", ${JSON.stringify(ytEnv)});
process.stdout.write(JSON.stringify({
  id: "A1b2C3d4E_5",
  title: "A song",
  channel: "A channel",
  duration: 12,
  live_status: "not_live",
  is_live: false,
}) + "\\n");
`,
  );
  await chmod(join(folder, binary), 0o755);
  const screenDir = await mkdtemp(join(tmpdir(), "lmq-screen-"));
  await writeFile(
    join(screenDir, "Xvfb"),
    `#!/usr/bin/env node
const { renameSync, writeFileSync, writeSync } = require("node:fs");
writeFileSync(${JSON.stringify(screenEnv)} + ".part", JSON.stringify({ pulseSink: process.env.PULSE_SINK ?? null }));
renameSync(${JSON.stringify(screenEnv)} + ".part", ${JSON.stringify(screenEnv)});
writeSync(3, "7\\n");
setInterval(() => {}, 1000);
`,
  );
  await chmod(join(screenDir, "Xvfb"), 0o755);
  vi.stubEnv("PATH", `${screenDir}:${process.env.PATH}`);
  vi.stubEnv("PULSE_SINK", "owner-choice");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    output: "room-speaker",
    print: () => undefined,
    exit: () => undefined,
    limits,
  });
  stops.push(async () => {
    await player.stop();
    await rm(home, { recursive: true, force: true });
    await rm(screenDir, { recursive: true, force: true });
  });
  await until(() => existsSync(argsFile) && existsSync(screenEnv));
  await until(() => (server?.sockets.length ?? 0) === 1);
  const socket = server.sockets[0];
  if (socket === undefined) throw new Error("No socket");
  socket.send(JSON.stringify({ type: "in-room", room: "room-1" }));
  socket.send(JSON.stringify({ type: "search", lookup: "lookup-1", text: "a song" }));
  await until(() => existsSync(ytEnv), 10_000);
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as { pulseSink?: string };
  expect(seen.pulseSink).toBe("room-speaker");
  expect(JSON.parse(await readFile(screenEnv, "utf8"))).toEqual({ pulseSink: "owner-choice" });
  expect(JSON.parse(await readFile(ytEnv, "utf8"))).toEqual({ pulseSink: "owner-choice" });
  expect(process.env.PULSE_SINK).toBe("owner-choice");
});

test("startPlayer without options keeps today's folder and profile", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const player = await startPlayer({
    home,
    address: server.address,
    browser,
    print: () => undefined,
    exit: () => undefined,
    limits,
  });
  stops.push(async () => {
    await player.stop();
    await rm(home, { recursive: true, force: true });
  });
  await until(() => existsSync(argsFile));
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as {
    argv: string[];
    pulseSink?: string;
  };
  expect(seen.argv[0]).toBe(
    `--user-data-dir=${join(home, ".local/share/local-music-queue/browser")}`,
  );
  expect(seen.pulseSink).toBe(process.env.PULSE_SINK);
});
