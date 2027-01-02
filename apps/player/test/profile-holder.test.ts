import { ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { endHolder, isProfileInUse } from "../src/profile-holder.ts";
import { until } from "./stand-in-server.ts";

const children: { close: () => unknown }[] = [];
const folders: string[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) child.close();
  for (const dir of folders.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "lmq-holder-"));
  folders.push(dir);
  return dir;
}

async function idlePid(): Promise<number> {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  children.push({ close: () => child.kill("SIGKILL") });
  const pid = child.pid;
  if (pid === undefined) throw new Error("No child");
  return pid;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function holdProfile(profile: string, command: string): Promise<number> {
  await mkdir(profile, { recursive: true });
  const holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", command]);
  children.push({ close: () => holder.kill("SIGKILL") });
  const pid = holder.pid;
  if (pid === undefined) throw new Error("No holder");
  await symlink(`machine-${pid}`, join(profile, "SingletonLock"));
  return pid;
}

async function fakeProc(
  dir: string,
  pid: number,
  cmdline: string,
  cgroup: string,
): Promise<string> {
  const proc = join(dir, "proc");
  const processDir = join(proc, String(pid));
  await mkdir(processDir, { recursive: true });
  await writeFile(join(processDir, "cmdline"), cmdline);
  await writeFile(join(processDir, "cgroup"), cgroup);
  return proc;
}

async function standInSystemctl(
  dir: string,
  options: {
    readonly log: string;
    readonly free?: string;
    readonly code?: number;
    readonly stallPid?: string;
  },
): Promise<string> {
  const path = join(dir, "systemctl");
  const source = `#!/usr/bin/env node
import { renameSync, unlinkSync, writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(options.log)}, JSON.stringify(process.argv.slice(2)));
const stallPid = ${JSON.stringify(options.stallPid ?? "")};
if (stallPid !== "") {
  writeFileSync(stallPid + ".part", String(process.pid));
  renameSync(stallPid + ".part", stallPid);
  setInterval(() => {}, 1000);
} else {
  const free = ${JSON.stringify(options.free ?? "")};
  if (free !== "") {
    try { unlinkSync(free); } catch {}
  }
  process.exit(${options.code ?? 0});
}
`;
  await writeFile(path, source);
  await chmod(path, 0o755);
  return path;
}

function positivePid(text: string): number | null {
  const pid = Number(text);
  if (!Number.isInteger(pid) || pid <= 0) return null;
  return pid;
}

function killPositive(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // The process has already gone.
  }
}

async function publishedPid(path: string): Promise<number> {
  await until(() => {
    if (!existsSync(path)) return false;
    return positivePid(readFileSync(path, "utf8")) !== null;
  });
  const pid = positivePid(readFileSync(path, "utf8"));
  if (pid === null) throw new Error("No process number");
  children.push({ close: () => killPositive(pid) });
  return pid;
}

function cmdlineOf(pid: number): string {
  try {
    return readFileSync(join("/proc", String(pid), "cmdline"), "utf8");
  } catch {
    return "";
  }
}

async function pointLock(profile: string, pid: number): Promise<void> {
  const lock = join(profile, "SingletonLock");
  try {
    await unlink(lock);
  } catch {
    // The first lock of a case is not there yet.
  }
  await symlink(`machine-${pid}`, lock);
}

const SNAP_SCOPE = "snap.brave.brave-1a2b3c4d-5e6f.scope";
const SNAP_CGROUP = `0::/user.slice/user-1000.slice/user@1000.service/app.slice/${SNAP_SCOPE}\n`;

test("a holder in a snap scope is ended through its scope", async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  const pid = await idlePid();
  await mkdir(profile);
  await symlink(`machine-${pid}`, join(profile, "SingletonLock"));
  const proc = await fakeProc(
    dir,
    pid,
    `/snap/brave/1/opt/brave.com/brave/brave --user-data-dir=${profile} --no-first-run`,
    SNAP_CGROUP,
  );
  const log = join(dir, "systemctl.json");
  const systemctl = await standInSystemctl(dir, {
    log,
    free: join(profile, "SingletonLock"),
  });
  await endHolder(profile, systemctl, proc);
  expect(JSON.parse(await readFile(log, "utf8"))).toEqual([
    "--user",
    "kill",
    "--signal=SIGKILL",
    SNAP_SCOPE,
  ]);
  expect(isProfileInUse(profile, proc)).toBe(false);
  // A missed scope must not fall through to a signal of this process number.
  expect(isRunning(pid)).toBe(true);
});

test("a holder outside a snap is killed", async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  const pid = await holdProfile(profile, `--user-data-dir=${profile}`);
  await until(() => isProfileInUse(profile));
  const log = join(dir, "systemctl.json");
  const systemctl = await standInSystemctl(dir, { log });
  await endHolder(profile, systemctl);
  await until(() => !isRunning(pid));
  expect(isProfileInUse(profile)).toBe(false);
  await expect(readFile(log, "utf8")).rejects.toThrow();
});

test("a browser with another profile is never ended", async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  await mkdir(profile);
  const other = spawn(process.execPath, [
    "-e",
    "setInterval(() => {}, 1000)",
    "--",
    `--user-data-dir=${profile}-dev`,
  ]);
  children.push({ close: () => other.kill("SIGKILL") });
  const otherPid = other.pid;
  if (otherPid === undefined) throw new Error("No other");
  await pointLock(profile, otherPid);
  await endHolder(profile);
  expect(isRunning(otherPid)).toBe(true);

  const alone = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", profile]);
  children.push({ close: () => alone.kill("SIGKILL") });
  const alonePid = alone.pid;
  if (alonePid === undefined) throw new Error("No alone");
  await pointLock(profile, alonePid);
  await endHolder(profile);
  expect(isRunning(alonePid)).toBe(true);

  const stranger = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  children.push({ close: () => stranger.kill("SIGKILL") });
  const strangerPid = stranger.pid;
  if (strangerPid === undefined) throw new Error("No stranger");
  await pointLock(profile, strangerPid);
  await endHolder(profile);
  expect(isRunning(strangerPid)).toBe(true);
});

test("a scope command that exits with 1 counts as done once the profile is free", async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  const pid = await idlePid();
  await mkdir(profile);
  await symlink(`machine-${pid}`, join(profile, "SingletonLock"));
  const proc = await fakeProc(
    dir,
    pid,
    `/snap/brave/1/opt/brave.com/brave/brave --user-data-dir=${profile} --no-first-run`,
    SNAP_CGROUP,
  );
  const log = join(dir, "systemctl.json");
  const systemctl = await standInSystemctl(dir, {
    log,
    free: join(profile, "SingletonLock"),
    code: 1,
  });
  await expect(endHolder(profile, systemctl, proc)).resolves.toBeUndefined();
  expect(isProfileInUse(profile, proc)).toBe(false);
  expect(isRunning(pid)).toBe(true);
});

test("an option that does not begin an argument does not hold the profile", async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  await mkdir(profile);
  const cases = [
    `brave\0--note=--user-data-dir=${profile}\0`,
    `brave\0--user-data-dir=${profile}-dev\0`,
    `brave --note=--user-data-dir=${profile}`,
    `brave --user-data-dir=${profile}-dev --no-first-run`,
  ];
  for (const cmdline of cases) {
    const pid = await idlePid();
    await pointLock(profile, pid);
    const proc = await fakeProc(dir, pid, cmdline, "0::/user.slice/user-1000.slice\n");
    expect(isProfileInUse(profile, proc)).toBe(false);
    const log = join(dir, `systemctl-${pid}.json`);
    const systemctl = await standInSystemctl(dir, { log });
    await endHolder(profile, systemctl, proc);
    expect(isRunning(pid)).toBe(true);
    await expect(readFile(log, "utf8")).rejects.toThrow();
  }
});

test("a stalled scope command is ended at the deadline", { timeout: 3_000 }, async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  const pid = await idlePid();
  await mkdir(profile);
  await symlink(`machine-${pid}`, join(profile, "SingletonLock"));
  const proc = await fakeProc(
    dir,
    pid,
    `/snap/brave/1/opt/brave.com/brave/brave --user-data-dir=${profile} --no-first-run`,
    SNAP_CGROUP,
  );
  const log = join(dir, "systemctl.json");
  const stallPidFile = join(dir, "systemctl.pid");
  const systemctl = await standInSystemctl(dir, { log, stallPid: stallPidFile });
  const [stallPid] = await Promise.all([
    publishedPid(stallPidFile),
    expect(endHolder(profile, systemctl, proc, 300)).rejects.toThrow(
      "The browser could not be closed.",
    ),
  ]);
  await until(() => !isRunning(stallPid));
  expect(isProfileInUse(profile, proc)).toBe(true);
  expect(isRunning(pid)).toBe(true);
});

test("a single argument that only contains the option does not hold the profile", async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  await mkdir(profile);
  const cases = [`--note=check --user-data-dir=${profile}`, `--user-data-dir=${profile} personal`];
  for (const argument of cases) {
    const holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", argument]);
    children.push({ close: () => holder.kill("SIGKILL") });
    const pid = holder.pid;
    if (pid === undefined) throw new Error("No holder");
    await until(() => cmdlineOf(pid).includes(argument));
    await pointLock(profile, pid);
    expect(isProfileInUse(profile)).toBe(false);
    await endHolder(profile);
    expect(isRunning(pid)).toBe(true);
  }
});

test("a flattened command with trailing NULs still holds the profile", async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  const pid = await idlePid();
  await mkdir(profile);
  await symlink(`machine-${pid}`, join(profile, "SingletonLock"));
  const proc = await fakeProc(
    dir,
    pid,
    `/snap/brave/1/opt/brave.com/brave/brave --user-data-dir=${profile} --no-first-run\0\0`,
    SNAP_CGROUP,
  );
  expect(isProfileInUse(profile, proc)).toBe(true);
});

test("a scope command that does not end after SIGKILL is not waited for", {
  timeout: 2_000,
}, async () => {
  const dir = await folder();
  const profile = join(dir, "profile");
  const pid = await idlePid();
  await mkdir(profile);
  await symlink(`machine-${pid}`, join(profile, "SingletonLock"));
  const proc = await fakeProc(
    dir,
    pid,
    `/snap/brave/1/opt/brave.com/brave/brave --user-data-dir=${profile} --no-first-run`,
    SNAP_CGROUP,
  );
  const log = join(dir, "systemctl.json");
  const stallPidFile = join(dir, "systemctl.pid");
  const systemctl = await standInSystemctl(dir, { log, stallPid: stallPidFile });
  const kill = ChildProcess.prototype.kill;
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  let reachedDeadline = false;
  ChildProcess.prototype.kill = function withheld() {
    reachedDeadline = true;
    return true;
  };
  try {
    const ending = endHolder(profile, systemctl, proc, 200);
    const failed = expect(ending).rejects.toThrow("The browser could not be closed.");
    // A busy machine may not show the PID until after the deadline.
    await until(() => reachedDeadline);
    const [stallPid] = await Promise.all([publishedPid(stallPidFile), failed]);
    expect(unhandled).toEqual([]);
    expect(isRunning(stallPid)).toBe(true);
    expect(isProfileInUse(profile, proc)).toBe(true);
    expect(isRunning(pid)).toBe(true);
  } finally {
    process.off("unhandledRejection", onUnhandled);
    ChildProcess.prototype.kill = kill;
  }
});
