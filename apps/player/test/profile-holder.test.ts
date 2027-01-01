import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { endHolder, isProfileInUse } from "../src/profile-holder.ts";
import { until } from "./stand-in-server.ts";

const children: { close: () => unknown }[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.close();
});

async function folder(): Promise<string> {
  return mkdtemp(join(tmpdir(), "lmq-holder-"));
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
  options: { readonly log: string; readonly free?: string; readonly code?: number },
): Promise<string> {
  const path = join(dir, "systemctl");
  const source = `#!/usr/bin/env node
import { unlinkSync, writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(options.log)}, JSON.stringify(process.argv.slice(2)));
const free = ${JSON.stringify(options.free ?? "")};
if (free !== "") {
  try { unlinkSync(free); } catch {}
}
process.exit(${options.code ?? 0});
`;
  await writeFile(path, source);
  await chmod(path, 0o755);
  return path;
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
  const pid = 424_242;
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
  const pid = 424_243;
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
});
