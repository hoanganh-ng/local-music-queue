import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startPlayer } from "../src/main.ts";
import { writeStandInBrowser } from "./stand-in-browser.ts";
import { type StandIn, startStandIn, until } from "./stand-in-server.ts";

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

async function homeWithYtDlp(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "lmq-home-"));
  const folder = join(home, ".local/share/local-music-queue");
  await mkdir(folder, { recursive: true });
  const binary = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
  await writeFile(join(folder, binary), "#!/bin/sh\n");
  return home;
}

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const limits = { profileMs: 500, pageMs: 800, earlyExitMs: 80, retryForMs: 200, closeMs: 500 };

test("the browser opens only after the first waiting, pairing-code or hello", async () => {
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
  stops.push(() => player.stop());
  await until(() => (server?.sockets.length ?? 0) === 1);
  expect(player.browserPid()).toBeNull();
  expect(existsSync(argsFile)).toBe(false);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  await until(() => player.browserPid() !== null && existsSync(argsFile));
});

test("hello in a room also opens the browser", async () => {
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
  stops.push(() => player.stop());
  await until(() => (server?.sockets.length ?? 0) === 1);
  expect(player.browserPid()).toBeNull();
  server.sockets[0]?.send(JSON.stringify({ type: "in-room", room: "room-1" }));
  await until(() => player.browserPid() !== null);
});

test("a problem ends with code 1 after the browser has closed", async () => {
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
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  await until(() => player.browserPid() !== null);
  const pid = player.browserPid();
  server.sockets[0]?.close(4005, "outdated");
  await until(() => codes.length === 1);
  expect(codes).toEqual([1]);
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
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "pairing-code", code: "ABC23467", expiresAt: 1 }));
  await until(() => player.pageAddress() !== null && player.browserPid() !== null);
  const address = player.pageAddress();
  if (address === null) throw new Error("No page");
  const token = new URL(address).pathname.split("/").filter(Boolean)[0];
  if (token === undefined) throw new Error("No token");
  expect(printed.join("\n")).toContain("ABC23467");
  expect(printed.join("\n")).not.toContain(token);
});

test("SIGINT closes the browser", async () => {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true });
  const child = spawn(process.execPath, [MAIN], {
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
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  await until(() => existsSync(argsFile));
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

async function openedPlayer(stand: { openPage?: boolean } = {}) {
  server = await startStandIn();
  const home = await homeWithYtDlp();
  const argsFile = join(home, "args.json");
  const browser = await writeStandInBrowser(home, { argsFile, openPage: true, ...stand });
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
  await until(() => (server?.sockets.length ?? 0) === 1);
  server.sockets[0]?.send(JSON.stringify({ type: "waiting" }));
  await until(() => player.browserPid() !== null);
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
  const { player, pid, codes, printed } = await openedPlayer();
  await player.stop();
  expect(isRunning(pid)).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(codes).toEqual([]);
  expect(printed).toEqual([]);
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

test("a page that never connects ends the player with code 1", async () => {
  const { pid, codes, printed } = await openedPlayer({ openPage: false });
  await until(() => codes.length === 1, 4_000);
  expect(codes).toEqual([1]);
  expect(printed).toEqual(["The player's page in the browser is not connected."]);
  expect(isRunning(pid)).toBe(false);
});
