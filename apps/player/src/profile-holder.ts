import { spawn } from "node:child_process";
import { readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";

const SNAP_SCOPE = /^snap\.brave\.brave-[0-9a-f-]+\.scope$/;
const FREE_MS = 5_000;

/** Brave names the process that holds a profile in this link. A crash leaves the link behind. */
export function isProfileInUse(profile: string, proc = "/proc"): boolean {
  const holder = readHolder(profile, proc);
  return holder !== null && holdsProfile(holder.cmdline, profile);
}

export async function endHolder(
  profile: string,
  systemctl = "systemctl",
  proc = "/proc",
): Promise<void> {
  // Read once: a later holder may be a new browser that must be left alone.
  const holder = readHolder(profile, proc);
  if (holder === null || !holdsProfile(holder.cmdline, profile)) return;
  const scope = snapScope(holder.pid, proc);
  if (scope === null) killProcess(holder.pid);
  // The snap's kill command exits with 1 even when the scope is gone.
  else await run(systemctl, ["--user", "kill", "--signal=SIGKILL", scope]);
  const started = Date.now();
  while (Date.now() - started < FREE_MS) {
    if (!isProfileInUse(profile, proc)) return;
    await delay(20);
  }
  if (!isProfileInUse(profile, proc)) return;
  throw new Error("The browser could not be closed.");
}

function readHolder(profile: string, proc: string): { pid: number; cmdline: string } | null {
  try {
    const pidText = /-(\d+)$/.exec(readlinkSync(join(profile, "SingletonLock")))?.[1];
    if (pidText === undefined) return null;
    const cmdline = readFileSync(join(proc, pidText, "cmdline"), "utf8");
    return { pid: Number(pidText), cmdline };
  } catch {
    return null;
  }
}

/** A path that only begins like this profile, or stands alone, belongs to somebody else. */
function holdsProfile(cmdline: string, profile: string): boolean {
  const flag = `--user-data-dir=${profile}`;
  let from = 0;
  for (;;) {
    const at = cmdline.indexOf(flag, from);
    if (at === -1) return false;
    const next = cmdline[at + flag.length];
    if (next === undefined || next === " " || next === "\0") return true;
    from = at + 1;
  }
}

function snapScope(pid: number, proc: string): string | null {
  try {
    const cgroup = readFileSync(join(proc, String(pid), "cgroup"), "utf8");
    for (const line of cgroup.trim().split("\n")) {
      const last = line.split("/").at(-1) ?? "";
      if (SNAP_SCOPE.test(last)) return last;
    }
    return null;
  } catch {
    return null;
  }
}

function killProcess(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // The holder has already gone.
  }
}

function run(program: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(program, [...args], { shell: false, stdio: "ignore" });
    child.on("error", () => resolve());
    child.on("exit", () => resolve());
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
