import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  symlink,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import {
  chooseProfile,
  closeBrowser,
  endBrowser,
  findBrowser,
  hasExited,
  openBrowser,
  openWhenProfileFree,
  waitForProfile,
} from "../src/browser.ts";
import { writeStandInBrowser } from "./stand-in-browser.ts";
import { until } from "./stand-in-server.ts";

const children: { close: () => void }[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.close();
});

async function folder(): Promise<string> {
  return mkdtemp(join(tmpdir(), "lmq-browser-"));
}

/** The tests also run where Brave's snap is not installed. */
const isInstalled = (path: string) => path === "/snap/bin/brave" || !path.startsWith("/nowhere/");

async function executable(path: string): Promise<void> {
  await writeFile(path, "#!/bin/sh\nexit 0\n");
  await chmod(path, 0o755);
}

test("findBrowser finds brave in PATH", async () => {
  const dir = await folder();
  const brave = join(dir, "brave");
  await executable(brave);
  expect(findBrowser("brave", dir)).toEqual({ program: brave, isSnap: false });
});

test("findBrowser finds brave-browser in PATH", async () => {
  const dir = await folder();
  const brave = join(dir, "brave-browser");
  await executable(brave);
  expect(findBrowser(undefined, dir)).toEqual({ program: brave, isSnap: false });
});

test("findBrowser uses the full snap path and starts that path", async () => {
  const found = findBrowser("/snap/bin/brave", "/unused", isInstalled);
  expect(found).toEqual({ program: "/snap/bin/brave", isSnap: true });
});

test("findBrowser classifies a snap after following links, but keeps the found path", async () => {
  const dir = await folder();
  const link = join(dir, "brave");
  await symlink("/snap/bin/brave", link);
  expect(findBrowser(link, dir, isInstalled)).toEqual({ program: link, isSnap: true });
});

test("findBrowser treats a package install as no snap", async () => {
  const dir = await folder();
  const installed = join(dir, "brave-browser");
  await executable(installed);
  const link = join(dir, "brave");
  await symlink(installed, link);
  expect(findBrowser(link, dir)).toEqual({ program: link, isSnap: false });
});

test("findBrowser uses /snap/bin/brave when brave-browser is missing", () => {
  expect(findBrowser(undefined, "/nowhere", isInstalled)).toEqual({
    program: "/snap/bin/brave",
    isSnap: true,
  });
});

test("findBrowser returns null when nothing is found", () => {
  expect(findBrowser("missing-browser", "/nowhere")).toBeNull();
});

test("a snap of another browser is refused", async () => {
  const dir = await folder();
  const other = join(dir, "chromium");
  await symlink("/snap/bin/brave", other);
  expect(findBrowser(other, dir, isInstalled)).toBeNull();
});

test("chooseProfile uses the snap folder for Brave snap", () => {
  expect(chooseProfile(true, "/home/owner")).toBe(
    "/home/owner/snap/brave/common/local-music-queue",
  );
});

test("chooseProfile uses the player folder when the browser is no snap", () => {
  expect(chooseProfile(false, "/home/owner")).toBe(
    "/home/owner/.local/share/local-music-queue/browser",
  );
});

test("the argument list opens the address with its own profile and a debugging pipe", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  const child = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/secret-part/",
    isHeadless: false,
  });
  children.push({ close: () => closeBrowser(child) });
  await until(() => {
    try {
      return readFileSync(argsFile, "utf8").length > 0;
    } catch {
      return false;
    }
  });
  await waitForProfile(profile, child, 1_000);
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as {
    argv: string[];
    execPath: string;
  };
  expect(seen.execPath).toBe(program);
  expect(seen.argv).toEqual([
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--autoplay-policy=no-user-gesture-required",
    "--remote-debugging-pipe",
    "http://127.0.0.1:9/secret-part/",
  ]);
});

test("headless adds --headless=new", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  const child = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
  });
  children.push({ close: () => closeBrowser(child) });
  await waitForProfile(profile, child, 1_000);
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as { argv: string[] };
  expect(seen.argv).toContain("--headless=new");
});

test("a browser that never writes its profile is closed", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile, writeProfile: false });
  const profile = join(dir, "profile");
  const child = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
  });
  children.push({ close: () => closeBrowser(child) });
  await expect(waitForProfile(profile, child, 200)).rejects.toThrow(/profile/i);
  await until(() => child.exitCode !== null || child.signalCode !== null);
  expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
});

test("a stand-in that refuses a profile in use is opened again once the older copy has gone", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const busyFile = join(dir, "busy");
  await writeFile(busyFile, "held");
  const program = await writeStandInBrowser(dir, { argsFile, busyFile });
  const profile = join(dir, "profile");
  const opened: unknown[] = [];
  const opening = openWhenProfileFree({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
    earlyExitMs: 300,
    retryForMs: 5_000,
    profileMs: 300,
    onOpen: (child) => {
      opened.push(child);
    },
    isEnding: () => false,
  });
  await until(() => {
    try {
      return readFileSync(argsFile, "utf8").length > 0;
    } catch {
      return false;
    }
  });
  await until(() => opened.length === 2);
  await unlink(busyFile);
  const child = await opening;
  expect(opened.at(-1)).toBe(child);
  children.push({ close: () => closeBrowser(child) });
  await waitForProfile(profile, child, 300);
  expect(JSON.parse(await readFile(join(profile, "Local State"), "utf8"))).toEqual({});
});

test("closing the debugging pipe ends the stand-in", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  const child = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
  });
  await waitForProfile(profile, child, 1_000);
  closeBrowser(child);
  await until(() => child.exitCode !== null || child.signalCode !== null);
  expect(child.killed || child.exitCode !== null).toBe(true);
});

test("openBrowser starts the found path, not the snap binary the links end at", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const real = await writeStandInBrowser(dir, { argsFile });
  const found = join(dir, "brave");
  await symlink(real, found);
  const profile = join(dir, "profile");
  const child = openBrowser({
    program: found,
    profile,
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
  });
  children.push({ close: () => closeBrowser(child) });
  await waitForProfile(profile, child, 1_000);
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as { execPath: string };
  expect(seen.execPath).toBe(found);
});

test("a hanging stand-in started without reading the pipe would block, so the pipe is read", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  const child = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
  });
  children.push({ close: () => closeBrowser(child) });
  await waitForProfile(profile, child, 1_000);
  await until(() => child.exitCode === null);
  expect(child.exitCode).toBeNull();
});

test("findBrowser follows a PATH name that is a snap link", async () => {
  const dir = await folder();
  await symlink("/snap/bin/brave", join(dir, "brave"));
  expect(findBrowser("brave", dir, isInstalled)).toEqual({
    program: join(dir, "brave"),
    isSnap: true,
  });
});

test("leftover Local State from an earlier run is not taken as this browser's profile", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile, writeProfile: false });
  const profile = join(dir, "profile");
  await mkdir(profile, { recursive: true });
  const leftover = join(profile, "Local State");
  await writeFile(leftover, "{}");
  const earlier = new Date(Date.now() - 60_000);
  await utimes(leftover, earlier, earlier);
  const child = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
  });
  children.push({ close: () => closeBrowser(child) });
  await expect(waitForProfile(profile, child, 200)).rejects.toThrow(/profile/i);
});

test("waitForProfile accepts Local State written in the given folder", async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  await mkdir(profile, { recursive: true });
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdio: "ignore",
  });
  children.push({
    close: () => {
      child.kill();
    },
  });
  await writeFile(join(profile, "Local State"), "{}");
  await waitForProfile(profile, child, 200);
});

test("a browser that does not close by itself is killed", async () => {
  const child = openBrowser({
    program: await ignoresItsPipe(),
    profile: "/unused",
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
  });
  expect(hasExited(child)).toBe(false);
  await endBrowser(child, 200);
  expect(child.signalCode).toBe("SIGKILL");
});

test("a browser that cannot be started counts as stopped", async () => {
  const child = openBrowser({
    program: "/nowhere/brave",
    profile: "/unused",
    address: "http://127.0.0.1:9/page/",
    isHeadless: true,
  });
  expect(hasExited(child)).toBe(true);
  await endBrowser(child);
});

async function ignoresItsPipe(): Promise<string> {
  const path = join(await folder(), "stubborn");
  await writeFile(path, "#!/usr/bin/env node\nsetInterval(() => {}, 1000);\n");
  await chmod(path, 0o755);
  return path;
}
