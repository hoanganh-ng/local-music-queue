import { type ChildProcess, spawn } from "node:child_process";
import { accessSync, constants, lstatSync, readlinkSync } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { endHolder, isProfileInUse } from "./profile-holder.ts";
import { CannotRun } from "./stop-reasons.ts";

const REOPEN_MS = 250;
const SCREEN_MS = 10_000;
const BRAVE_NAMES = new Set(["brave", "brave-browser"]);

export function findBrowser(
  setting: string | undefined,
  path: string,
  canRun: (file: string) => boolean = isExecutable,
): { program: string; isSnap: boolean } | null {
  const names = setting ? [setting] : ["brave-browser", "/snap/bin/brave"];
  for (const name of names) {
    const found = locate(name, path, canRun);
    if (found === null) continue;
    const snap = isSnap(found);
    // A snap of another browser would be given Brave's profile folder.
    if (snap && !BRAVE_NAMES.has(basename(found))) return null;
    return { program: found, isSnap: snap };
  }
  return null;
}

export function chooseProfile(isSnap: boolean, home: string, name = "local-music-queue"): string {
  return isSnap
    ? join(home, "snap/brave/common", name)
    : join(home, ".local/share", name, "browser");
}

/** A browser and the screen it is shown on. */
export type OpenedBrowser = { readonly child: ChildProcess; readonly screen: Screen };
export type Screen = { readonly display: string; readonly close: () => void };

/**
 * A screen in memory. YouTube stops a song within a minute in a browser that runs headless or
 * under remote control, so the browser is always an ordinary one with a window. On a monitor
 * somebody could minimise that window, and the music would stop.
 */
export async function startScreen(program = "Xvfb"): Promise<Screen> {
  // It ends by itself when the browser on it has gone, even if this program died before that.
  const args = ["-displayfd", "3", "-screen", "0", "1280x720x24", "-nolisten", "tcp", "-terminate"];
  const child = spawn(program, args, {
    shell: false,
    detached: true, // Ctrl+C in a terminal must reach this program only
    stdio: ["ignore", "ignore", "ignore", "pipe"],
  });
  let missing = false;
  const number = await new Promise<string | null>((resolve) => {
    const limit = setTimeout(() => resolve(null), SCREEN_MS);
    const answer = (text: string | null) => {
      clearTimeout(limit);
      resolve(text);
    };
    child.once("error", (error: NodeJS.ErrnoException) => {
      missing = error.code === "ENOENT";
      answer(null);
    });
    child.once("exit", () => answer(null));
    child.stdio[3]?.once("data", (data) => answer(String(data).trim()));
  });
  if (number === null || !/^\d+$/.test(number)) {
    child.kill();
    if (missing) throw new CannotRun("Xvfb is missing. Install the package xvfb.", "no-screen");
    throw new Error("Xvfb did not start. Install the package xvfb.");
  }
  return { display: `:${number}`, close: () => void child.kill() };
}

export function openBrowser(options: {
  program: string;
  profile: string;
  address: string;
  screen: Screen;
  output?: string | null;
}): OpenedBrowser {
  const { screen } = options;
  const args = [
    `--user-data-dir=${options.profile}`,
    "--no-first-run",
    "--autoplay-policy=no-user-gesture-required",
    "--ozone-platform=x11",
    options.address,
  ];
  const env: NodeJS.ProcessEnv = { ...process.env, DISPLAY: screen.display };
  delete env.WAYLAND_DISPLAY;
  // Only Brave is told, so calls and notifications stay on the computer's own choice.
  if (options.output) env.PULSE_SINK = options.output;
  // Start the path that was found: a snap decides by the name it was called with.
  const child = spawn(options.program, args, {
    shell: false,
    detached: true, // Ctrl+C in a terminal must reach this program only
    stdio: "ignore",
    env,
  });
  // A browser that cannot start, or goes away, is noticed by hasExited.
  child.on("error", () => undefined);
  return { child, screen };
}

/** Whether it ended within the limit. */
export function waitForExit(child: ChildProcess, limitMs: number): Promise<boolean> {
  if (hasExited(child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const ended = () => {
      clearTimeout(limit);
      resolve(true);
    };
    const limit = setTimeout(() => {
      child.off("exit", ended);
      resolve(hasExited(child));
    }, limitMs);
    child.once("exit", ended);
  });
}

/** Its page is asked first: the snap package of Brave ignores signals. */
export async function endBrowser(
  { child, screen }: OpenedBrowser,
  closePage: () => void,
  limitMs: number,
  profile: string,
  holderMs = 5_000,
  systemctl = "systemctl",
  proc = "/proc",
): Promise<void> {
  closePage();
  const hasClosed = await waitForExit(child, limitMs);
  screen.close();
  if (!hasClosed && !(await waitForExit(child, limitMs))) {
    child.kill("SIGKILL");
    await waitForExit(child, limitMs);
  }
  // A snap ignores signals to its processes; ending the holder is what frees the profile.
  // If even that fails, this program must still end: the next start tries again, and says so.
  await endHolder(profile, systemctl, proc, holderMs).catch(() => undefined);
}

export async function waitForProfile(
  profile: string,
  child: ChildProcess,
  limitMs: number,
  started = Date.now(),
): Promise<void> {
  while (Date.now() - started < limitMs) {
    if (await wroteProfileSince(profile, started)) return;
    if (hasExited(child)) break;
    await delay(20);
  }
  if (await wroteProfileSince(profile, started)) return;
  throw new Error(
    hasExited(child) ? "The browser stopped." : "The browser is using another profile.",
  );
}

/** While an older copy still holds the profile, a new browser would hand its page over and end. */
export async function openWhenProfileFree(options: {
  program: string;
  profile: string;
  address: string;
  output?: string | null;
  openScreen: () => Promise<Screen>;
  earlyExitMs: number;
  retryForMs: number;
  profileMs: number;
  holderMs?: number;
  systemctl?: string | undefined;
  proc?: string | undefined;
  onOpen: (browser: OpenedBrowser) => void;
  isEnding: () => boolean;
}): Promise<OpenedBrowser> {
  const deadline = Date.now() + options.retryForMs;
  for (;;) {
    while (
      isProfileInUse(options.profile, options.proc) &&
      Date.now() < deadline &&
      !options.isEnding()
    ) {
      await delay(REOPEN_MS);
    }
    if (options.isEnding()) throw new Error("The player is stopping.");
    await endHolder(options.profile, options.systemctl, options.proc, options.holderMs);
    const screen = await options.openScreen();
    if (options.isEnding()) {
      screen.close();
      throw new Error("The player is stopping.");
    }
    const opened = Date.now();
    let browser: OpenedBrowser;
    try {
      browser = openBrowser({
        program: options.program,
        profile: options.profile,
        address: options.address,
        screen,
        ...(options.output === undefined ? {} : { output: options.output }),
      });
    } catch (error) {
      screen.close();
      throw error;
    }
    options.onOpen(browser);
    if (!(await waitForExit(browser.child, options.earlyExitMs))) {
      await waitForProfile(options.profile, browser.child, options.profileMs, opened);
      return browser;
    }
    screen.close();
    if (Date.now() >= deadline) throw new Error("The browser stopped as soon as it opened.");
    await delay(REOPEN_MS);
  }
}

function locate(name: string, path: string, canRun: (file: string) => boolean): string | null {
  if (name.includes("/")) return canRun(name) ? name : null;
  for (const dir of path.split(delimiter)) {
    if (dir === "") continue;
    const full = join(dir, name);
    if (canRun(full)) return full;
  }
  return null;
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function isSnap(found: string): boolean {
  let current = resolve(found);
  const seen = new Set<string>();
  for (;;) {
    if (underSnap(current) || underSnap(found)) return true;
    if (seen.has(current)) return false;
    seen.add(current);
    try {
      if (!lstatSync(current).isSymbolicLink()) return false;
      current = resolve(dirname(current), readlinkSync(current));
    } catch {
      return false;
    }
  }
}

function underSnap(path: string): boolean {
  return path === "/snap" || path.startsWith("/snap/");
}

async function wroteProfileSince(profile: string, since: number): Promise<boolean> {
  try {
    const info = await stat(join(profile, "Local State"));
    // A file left from an earlier run does not prove this browser used the folder.
    return info.isFile() && info.mtimeMs >= since - 1_000;
  } catch {
    return false;
  }
}

export function hasExited(child: ChildProcess): boolean {
  // Without a process ID it never started.
  return child.pid === undefined || child.exitCode !== null || child.signalCode !== null;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
