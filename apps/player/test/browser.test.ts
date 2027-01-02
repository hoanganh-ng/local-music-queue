import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import {
  chooseProfile,
  endBrowser,
  findBrowser,
  hasExited,
  openBrowser,
  openWhenProfileFree,
  type Screen,
  startScreen,
  waitForProfile,
} from "../src/browser.ts";
import { isProfileInUse } from "../src/profile-holder.ts";
import { writeStandInBrowser } from "./stand-in-browser.ts";
import { until } from "./stand-in-server.ts";

const SCREEN: Screen = { display: ":7", close: () => undefined };
const children: { close: () => unknown }[] = [];

const folders: string[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) child.close();
  vi.unstubAllEnvs();
  for (const dir of folders.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "lmq-browser-"));
  folders.push(dir);
  return dir;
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

test("chooseProfile uses the same name for the snap folder", () => {
  expect(chooseProfile(true, "/home/owner", "local-music-queue-dev")).toBe(
    "/home/owner/snap/brave/common/local-music-queue-dev",
  );
  expect(chooseProfile(false, "/home/owner", "local-music-queue-dev")).toBe(
    "/home/owner/.local/share/local-music-queue-dev/browser",
  );
});

test("the argument list opens the address with its own profile and nothing that YouTube refuses", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  const { child } = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/secret-part/",
    screen: SCREEN,
  });
  children.push({ close: () => child.kill("SIGKILL") });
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
    "--ozone-platform=x11",
    "http://127.0.0.1:9/secret-part/",
  ]);
});

test("readers of the earlier argument record never see a partial replacement", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const earlier = join(dir, "earlier");
  await writeFile(argsFile, "{}");
  // A reader that already opened the file still sees this inode.
  await link(argsFile, earlier);
  const profile = join(dir, "profile");
  const { child } = openBrowser({
    program: await writeStandInBrowser(dir, { argsFile }),
    profile,
    address: "http://127.0.0.1:9/page/",
    screen: SCREEN,
  });
  children.push({ close: () => child.kill("SIGKILL") });
  await waitForProfile(profile, child, 3_000);
  expect(await readFile(earlier, "utf8")).toBe("{}");
  expect(JSON.parse(await readFile(argsFile, "utf8"))).toMatchObject({ pid: child.pid });
});

test("a browser that never writes its profile is refused", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile, writeProfile: false });
  const profile = join(dir, "profile");
  const { child } = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    screen: SCREEN,
  });
  children.push({ close: () => child.kill("SIGKILL") });
  await expect(waitForProfile(profile, child, 200)).rejects.toThrow(/profile/i);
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
    openScreen: async () => SCREEN,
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
  const browser = await opening;
  const { child } = browser;
  expect(opened.at(-1)).toBe(browser);
  children.push({ close: () => child.kill("SIGKILL") });
  await waitForProfile(profile, child, 300);
  expect(JSON.parse(await readFile(join(profile, "Local State"), "utf8"))).toEqual({});
});

test("openBrowser starts the found path, not the snap binary the links end at", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const real = await writeStandInBrowser(dir, { argsFile });
  const found = join(dir, "brave");
  await symlink(real, found);
  const profile = join(dir, "profile");
  const { child } = openBrowser({
    program: found,
    profile,
    address: "http://127.0.0.1:9/page/",
    screen: SCREEN,
  });
  children.push({ close: () => child.kill("SIGKILL") });
  await waitForProfile(profile, child, 1_000);
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as { execPath: string };
  expect(seen.execPath).toBe(found);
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
  const { child } = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    screen: SCREEN,
  });
  children.push({ close: () => child.kill("SIGKILL") });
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

test("a browser that does not close when asked loses its screen, then is killed", async () => {
  const done: string[] = [];
  const screen: Screen = { display: ":7", close: () => done.push("screen") };
  const browser = openBrowser({
    program: await stubborn(),
    profile: "/unused",
    address: "http://127.0.0.1:9/page/",
    screen,
  });
  expect(hasExited(browser.child)).toBe(false);
  await endBrowser(browser, () => done.push("asked"), 200, "/unused");
  expect(done).toEqual(["asked", "screen"]);
  expect(browser.child.signalCode).toBe("SIGKILL");
});

test("a browser that cannot be started counts as stopped", async () => {
  const browser = openBrowser({
    program: "/nowhere/brave",
    profile: "/unused",
    address: "http://127.0.0.1:9/page/",
    screen: SCREEN,
  });
  expect(hasExited(browser.child)).toBe(true);
  await endBrowser(browser, () => undefined, 200, "/unused");
});

test("a screen opened for a browser that cannot start is closed", async () => {
  const dir = await folder();
  const closed: string[] = [];
  await expect(
    openWhenProfileFree({
      program: await writeStandInBrowser(dir, { argsFile: join(dir, "args.json") }),
      profile: join(dir, "profile"),
      address: "http://127.0.0.1:9/page/",
      output: "has\0nul",
      openScreen: async () => ({ display: ":7", close: () => closed.push("screen") }),
      earlyExitMs: 100,
      retryForMs: 200,
      profileMs: 200,
      onOpen: () => undefined,
      isEnding: () => false,
    }),
  ).rejects.toThrow();
  expect(closed).toEqual(["screen"]);
});

test("a chosen output is given to the browser as PULSE_SINK", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  vi.stubEnv("PULSE_SINK", "owner-choice");
  const { child } = openBrowser({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    screen: SCREEN,
    output: "room-speaker",
  });
  children.push({ close: () => child.kill("SIGKILL") });
  await waitForProfile(profile, child, 1_000);
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as { pulseSink?: string };
  expect(seen.pulseSink).toBe("room-speaker");
  expect(process.env.PULSE_SINK).toBe("owner-choice");
});

test("the browser is told to use the screen in memory and no other", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  vi.stubEnv("WAYLAND_DISPLAY", "wayland-0");
  const address = "http://127.0.0.1:9/page/";
  const { child } = openBrowser({ program, profile, address, screen: SCREEN });
  children.push({ close: () => child.kill("SIGKILL") });
  await waitForProfile(profile, child, 1_000);
  const seen = JSON.parse(await readFile(argsFile, "utf8")) as Record<string, unknown>;
  expect(seen).toMatchObject({ display: ":7" });
  expect(seen.wayland).toBeUndefined();
});

test("startScreen gives the number Xvfb chose, and closes it", async () => {
  const dir = await folder();
  const pidFile = join(dir, "pid");
  const program = await script(
    dir,
    `const { writeFileSync, writeSync } = require("node:fs");
     writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
     writeSync(3, "42\\n");
     setInterval(() => {}, 1000);`,
  );
  const screen = await startScreen(program);
  expect(screen.display).toBe(":42");
  const pid = Number(await readFile(pidFile, "utf8"));
  screen.close();
  await until(() => {
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      return true;
    }
  });
});

test("an Xvfb that is there but may not run is not called missing", async () => {
  const program = join(await folder(), "Xvfb");
  await writeFile(program, "", { mode: 0o600 });
  await expect(startScreen(program)).rejects.toThrow("Xvfb did not start.");
});

test("without Xvfb the message says what to install", async () => {
  await expect(startScreen("/nowhere/Xvfb")).rejects.toThrow(/Install the package xvfb/);
  await expect(startScreen(await script(await folder(), "process.exit(1)"))).rejects.toThrow(
    /xvfb/,
  );
});

test("a profile is in use only while the process that holds it runs with it", async () => {
  const profile = join(await folder(), "profile");
  await mkdir(profile);
  expect(isProfileInUse(profile)).toBe(false);
  const lock = join(profile, "SingletonLock");
  // Another program may have been given the number of a browser that crashed.
  await symlink(`machine-${process.pid}`, lock);
  expect(isProfileInUse(profile)).toBe(false);
  await unlink(lock);
  const holder = spawn(process.execPath, [
    "-e",
    "setInterval(() => {}, 1000)",
    "--",
    `--user-data-dir=${profile}`,
  ]);
  children.push({ close: () => holder.kill("SIGKILL") });
  await symlink(`machine-${holder.pid}`, lock);
  await until(() => isProfileInUse(profile));
  holder.kill("SIGKILL");
  await until(() => !isProfileInUse(profile));
});

test("no browser is opened while an older copy holds the profile", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  await mkdir(profile);
  const holder = spawn(process.execPath, [
    "-e",
    "setInterval(() => {}, 1000)",
    "--",
    `--user-data-dir=${profile}`,
  ]);
  children.push({ close: () => holder.kill("SIGKILL") });
  await symlink(`machine-${holder.pid}`, join(profile, "SingletonLock"));
  await until(() => isProfileInUse(profile));
  let opened = 0;
  const opening = openWhenProfileFree({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    openScreen: async () => SCREEN,
    earlyExitMs: 100,
    retryForMs: 5_000,
    profileMs: 1_000,
    onOpen: ({ child }) => {
      opened++;
      children.push({ close: () => child.kill("SIGKILL") });
    },
    isEnding: () => false,
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(opened).toBe(0);
  holder.kill("SIGKILL");
  await opening;
  expect(opened).toBe(1);
});

test("a frozen older copy is ended before the new one opens", async () => {
  const dir = await folder();
  const argsFile = join(dir, "args.json");
  const program = await writeStandInBrowser(dir, { argsFile });
  const profile = join(dir, "profile");
  await mkdir(profile);
  const holder = spawn(process.execPath, [
    "-e",
    "setInterval(() => {}, 1000)",
    "--",
    `--user-data-dir=${profile}`,
  ]);
  children.push({ close: () => holder.kill("SIGKILL") });
  const pid = holder.pid;
  if (pid === undefined) throw new Error("No holder");
  holder.kill("SIGSTOP");
  await symlink(`machine-${pid}`, join(profile, "SingletonLock"));
  await until(() => isProfileInUse(profile));
  const browser = await openWhenProfileFree({
    program,
    profile,
    address: "http://127.0.0.1:9/page/",
    openScreen: async () => {
      // The stand-in writes Local State without the lock, so this must be checked before it starts.
      expect(isProfileInUse(profile)).toBe(false);
      return SCREEN;
    },
    earlyExitMs: 100,
    retryForMs: 300,
    profileMs: 1_000,
    onOpen: ({ child }) => {
      expect(isProfileInUse(profile)).toBe(false);
      children.push({ close: () => child.kill("SIGKILL") });
    },
    isEnding: () => false,
  });
  expect(isProfileInUse(profile)).toBe(false);
  await until(() => {
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      return true;
    }
  });
  await waitForProfile(profile, browser.child, 1_000);
});

async function stubborn(): Promise<string> {
  return script(await folder(), "setInterval(() => {}, 1000);");
}

async function script(dir: string, body: string): Promise<string> {
  const path = join(dir, "program");
  await writeFile(path, `#!/usr/bin/env node\n${body}\n`);
  await chmod(path, 0o755);
  return path;
}
