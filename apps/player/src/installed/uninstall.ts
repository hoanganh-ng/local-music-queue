import { lstatSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { readSettings } from "../settings.ts";
import type { Command } from "./command.ts";
import { checkParents, ownership, planParentCleanup, UNITS } from "./installation-paths.ts";

const STILL_RUNNING =
  "The player is still running, but its service file is not the player's. Stop it first: systemctl --user stop mueue";

export async function uninstall({ home, places, service, ask, print, user, loginctl }: Command) {
  const answer = await ask(
    "This removes the player from this computer. To free your account too, first press Unpair on the Home page. Type yes to go on:",
  );
  if (answer !== "yes") return 0;
  checkParents(home);
  const folder = lstatSync(places.folder, { throwIfNoEntry: false });
  const prune = folder?.isDirectory() ? await planParentCleanup(home, places.folder) : null;
  const lingering =
    folder?.isDirectory() &&
    lstatSync(join(places.folder, "settings.json"), { throwIfNoEntry: false })?.isFile() &&
    (await readSettings(places.folder)).turnedOnLingering;
  // Stopping the units may take time. Check again at each deletion.
  function remove(path: string, recursive = false) {
    checkParents(home);
    return rm(path, { recursive, force: true });
  }
  const units = [];
  for (const name of UNITS) {
    if ((await ownership(join(places.units, name))) === "ours") units.push(name);
  }
  if (!units.includes("mueue.service")) {
    const { isRunning, isActivating } = await service.view();
    if (isRunning || isActivating) {
      print(STILL_RUNNING);
      return 1;
    }
  }
  if (units.length) await service.remove(units.map((name) => name.replace(".service", "")));
  checkParents(home);
  const hasFolder = lstatSync(places.folder, { throwIfNoEntry: false })?.isDirectory();
  if (hasFolder) await remove(join(places.folder, "secret"));
  await remove(places.snapProfile, true);
  if (hasFolder) await remove(join(places.folder, "browser"), true);
  for (const name of units) {
    const path = join(places.units, name);
    if ((await ownership(path)) === "ours") await remove(path);
  }
  await service.reload();
  await remove(places.folder, true);
  const refused = lingering && (await loginctl(["--no-ask-password", "disable-linger"])).code !== 0;
  if (refused) print(`Could not turn off lingering. Run: sudo loginctl disable-linger ${user}`);
  if ((await ownership(places.command)) === "ours") await remove(places.command);
  await prune?.();
  print(
    "Removed. If you did not press Unpair, your account still shows this speaker as offline until you do.",
  );
  return refused ? 1 : 0;
}
