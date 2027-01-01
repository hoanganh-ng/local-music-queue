import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, copyFile, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { basename, delimiter, dirname, join } from "node:path";
import { isProfileInUse } from "../profile-holder.ts";
import { readSettings, writeSettings } from "../settings.ts";
import type { Command } from "./command.ts";
import {
  clearInstallationMarker,
  isInstalling,
  ownership,
  prepareFolder,
  UNITS,
} from "./installation-paths.ts";
import type { ServiceView } from "./service.ts";
import { showStatus } from "./show-status.ts";
import { update } from "./update.ts";
import { addVersion, pointTo, versionAt } from "./versions.ts";

export const STOPPED = "The player is stopped. Start it first: mueue start";

export async function install(deps: Command, view: ServiceView) {
  const { places, print, path, service } = deps;
  const pending = isInstalling(deps.home, places);
  const first = !view.isInstalled || pending;
  if (first || !(await versionAt(places.current))) {
    for (const file of destinations(deps)) {
      if ((await ownership(file)) !== "other") continue;
      print(`${file} is already there and is not from this player. Nothing was changed.`);
      return 1;
    }
  }
  if (!first && !view.isEnabled) {
    print(STOPPED);
    return 1;
  }
  if (!view.isInstalled && (await startedByHand(deps))) {
    print(
      "A player started by hand is running. End it, then paste the line again. Nothing was changed.",
    );
    return 1;
  }
  const code = first ? await firstInstall(deps) : await update(deps, deps.version);
  if (!path.split(delimiter).includes(dirname(places.command)))
    print(`Type it in full: ${shellPath(places.command)}`);
  const current = await versionAt(places.current);
  if (!current) throw new Error("No installed version.");
  await showStatus(deps, await service.view(), current);
  return code;
}

function shellPath(path: string) {
  return /^[A-Za-z0-9/._-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}

function destinations({ places }: Command) {
  return [places.command, ...UNITS.map((name) => join(places.units, name))];
}

async function putInPlace(source: string, path: string) {
  const part = `${path}.${randomUUID()}.part`;
  await copyFile(join(source, basename(path)), part, constants.COPYFILE_EXCL);
  try {
    await rename(part, path);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}

async function startedByHand({ home, places, proc }: Command) {
  if (
    isProfileInUse(places.snapProfile, proc) ||
    isProfileInUse(join(places.folder, "browser"), proc)
  )
    return true;
  for (const pid of await readdir(proc)) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const args = await readFile(join(proc, pid, "cmdline"), "utf8");
      if (!args.split("\0").some((arg) => arg.endsWith("apps/player/src/main.ts"))) continue;
      const environment = await readFile(join(proc, pid, "environ"), "utf8");
      if (environment.split("\0").find((entry) => entry.startsWith("HOME=")) === `HOME=${home}`)
        return true;
    } catch {
      // It may have ended, or belong to somebody else.
    }
  }
  return false;
}

async function firstInstall(deps: Command) {
  const { home, places, source, service, version, isReady } = deps;
  await prepareFolder(home, places);
  await chmod(places.folder, 0o700);
  await addVersion(places, source, version);
  await pointTo(places.current, join("versions", version));
  await mkdir(dirname(places.command), { recursive: true });
  await mkdir(places.units, { recursive: true });
  for (const path of destinations(deps)) await putInPlace(source, path);
  await enableLingering(deps);
  await service.reload();
  await service.turnOn();
  await clearInstallationMarker(home, places);
  return (await isReady(version, 300_000)) ? 0 : 1;
}

async function enableLingering({ loginctl, user, places, print }: Command) {
  const before = await loginctl(["show-user", user, "--property=Linger", "--value"]);
  if (before.code === 0 && before.stdout.trim() === "yes") return;
  const enabled = await loginctl(["--no-ask-password", "enable-linger"]);
  if (enabled.code !== 0) {
    print(`To start before anyone signs in, run: sudo loginctl enable-linger ${user}`);
  } else if (before.code === 0 && before.stdout.trim() === "no") {
    const settings = await readSettings(places.folder);
    await writeSettings(places.folder, { ...settings, turnedOnLingering: true });
  }
}
