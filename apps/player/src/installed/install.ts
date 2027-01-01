import { chmod, copyFile, mkdir, readdir, readFile } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import { isProfileInUse } from "../profile-holder.ts";
import { readSettings, writeSettings } from "../settings.ts";
import type { Command } from "./command.ts";
import { prepareFolder, UNITS } from "./installation-paths.ts";
import { showStatus } from "./show-status.ts";
import { update } from "./update.ts";
import { addVersion, pointTo, versionAt } from "./versions.ts";

export async function install(deps: Command, installed: boolean) {
  const { places, print, path, service } = deps;
  if (!installed && (await startedByHand(deps))) {
    print(
      "A player started by hand is running. End it, then paste the line again. Nothing was changed.",
    );
    return 1;
  }
  const code = installed ? await update(deps, deps.version) : await firstInstall(deps);
  if (!path.split(delimiter).includes(dirname(places.command)))
    print(`Type it in full: ${places.command}`);
  const current = await versionAt(places.current);
  if (!current) throw new Error("No installed version.");
  await showStatus(deps, await service.view(), current);
  return code;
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
  await copyFile(join(source, "mueue"), places.command);
  for (const unit of UNITS) await copyFile(join(source, unit), join(places.units, unit));
  await enableLingering(deps);
  await service.reload();
  await service.turnOn();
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
