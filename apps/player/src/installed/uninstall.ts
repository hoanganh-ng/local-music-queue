import { lstatSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { readSettings } from "../settings.ts";
import type { Command } from "./command.ts";
import { checkParents, planParentCleanup, UNITS } from "./installation-paths.ts";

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
  await service.remove();
  for (const unit of UNITS) await remove(join(places.units, unit));
  await service.reload();
  await remove(places.snapProfile, true);
  await remove(places.folder, true);
  const refused = lingering && (await loginctl(["--no-ask-password", "disable-linger"])).code !== 0;
  if (refused) print(`Could not turn off lingering. Run: sudo loginctl disable-linger ${user}`);
  await remove(places.command);
  await prune?.();
  print(
    "Removed. If you did not press Unpair, your account still shows this speaker as offline until you do.",
  );
  return refused ? 1 : 0;
}
