import { type ChildProcess, spawn } from "node:child_process";
import { accessSync, constants, lstatSync, readlinkSync } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, delimiter, dirname, join, resolve } from "node:path";

const CLOSE_MS = 5_000;
const REOPEN_MS = 250;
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

export function chooseProfile(isSnap: boolean, home: string): string {
  return isSnap
    ? join(home, "snap/brave/common/local-music-queue")
    : join(home, ".local/share/local-music-queue/browser");
}

export function openBrowser(options: {
  program: string;
  profile: string;
  address: string;
  isHeadless: boolean;
}): ChildProcess {
  const args = [
    `--user-data-dir=${options.profile}`,
    "--no-first-run",
    "--autoplay-policy=no-user-gesture-required",
    "--remote-debugging-pipe",
  ];
  if (options.isHeadless) args.push("--headless=new");
  args.push(options.address);
  // Start the path that was found: a snap decides by the name it was called with.
  const child = spawn(options.program, args, {
    shell: false,
    stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
  });
  // A browser that cannot start, or goes away, is noticed by hasExited.
  child.on("error", () => undefined);
  for (const pipe of child.stdio) pipe?.on("error", () => undefined);
  // The browser blocks if nobody reads the debugging pipe.
  child.stdio[4]?.on("data", () => undefined);
  return child;
}

export function closeBrowser(child: ChildProcess): void {
  child.stdio[3]?.destroy();
  child.stdio[4]?.destroy();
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

export async function endBrowser(child: ChildProcess, limitMs = CLOSE_MS): Promise<void> {
  closeBrowser(child);
  if (await waitForExit(child, limitMs)) return;
  child.kill("SIGKILL");
  await waitForExit(child, limitMs);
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
  const hasStopped = hasExited(child);
  await endBrowser(child);
  throw new Error(hasStopped ? "The browser stopped." : "The browser is using another profile.");
}

/** While an older copy still holds the profile, a new browser hands its page over and ends. */
export async function openWhenProfileFree(options: {
  program: string;
  profile: string;
  address: string;
  isHeadless: boolean;
  earlyExitMs: number;
  retryForMs: number;
  profileMs: number;
  onOpen: (child: ChildProcess) => void;
  isEnding: () => boolean;
}): Promise<ChildProcess> {
  const deadline = Date.now() + options.retryForMs;
  for (;;) {
    const opened = Date.now();
    const child = openBrowser(options);
    options.onOpen(child);
    if (!(await waitForExit(child, options.earlyExitMs))) {
      await waitForProfile(options.profile, child, options.profileMs, opened);
      return child;
    }
    if (Date.now() >= deadline) throw new Error("The browser stopped as soon as it opened.");
    await delay(REOPEN_MS);
    if (options.isEnding()) throw new Error("The player is stopping.");
  }
}

export function hasDisplay(env: NodeJS.Dict<string> = process.env): boolean {
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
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
