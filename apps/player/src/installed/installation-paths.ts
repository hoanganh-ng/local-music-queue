import { lstatSync } from "node:fs";
import { lstat, mkdir, open, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Places } from "./places.ts";

export const UNITS = ["mueue.service", "mueue-switch.service"];

export async function ownership(path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return "missing";
  if (!info.isFile()) return "other";
  const file = await open(path, "r").catch(() => null);
  if (!file) return "other";
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(512));
    const lines = buffer.toString("utf8", 0, bytesRead).split("\n", 4);
    const marker =
      basename(path) === "mueue" ? /^# mueue: copied to( |$)/ : /^Description=Mueue player(,|$)/;
    return lines.some((line) => marker.test(line)) ? "ours" : "other";
  } finally {
    await file.close();
  }
}

// These folders can also belong to other programs. Keep even empty ones that were here before.
const parents = {
  local: ".local",
  bin: ".local/bin",
  share: ".local/share",
  config: ".config",
  systemd: ".config/systemd",
  units: ".config/systemd/user",
  snap: "snap",
  brave: "snap/brave",
  snapData: "snap/brave/common",
};

export function checkParents(home: string) {
  const missing: string[] = [];
  for (const [key, relative] of Object.entries(parents)) {
    const info = lstatSync(join(home, relative), { throwIfNoEntry: false });
    if (!info) missing.push(key);
    else if (!info.isDirectory()) throw new Error("Expected a directory under the home folder.");
  }
  return missing;
}

export function isInstalling(home: string, places: Places) {
  checkParents(home);
  const folder = lstatSync(places.folder, { throwIfNoEntry: false });
  return folder?.isDirectory() && lstatSync(places.installing, { throwIfNoEntry: false })?.isFile();
}

export async function clearInstallationMarker(home: string, places: Places) {
  if (isInstalling(home, places)) await rm(places.installing);
}

export async function prepareFolder(home: string, places: Places) {
  const missing = checkParents(home);
  for (const path of [places.folder, places.versions, places.installing]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error("Linked installation path.");
  }
  await mkdir(places.folder, { recursive: true, mode: 0o700 });
  if (!(await lstat(places.folder)).isDirectory()) throw new Error("Expected a player folder.");
  await writeFile(places.installing, "", { flag: "a", mode: 0o600, flush: true });
  await writeFile(join(places.folder, "created-parents"), missing.join("\n"), {
    mode: 0o600,
    flag: "wx",
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
}

export async function planParentCleanup(home: string, folder: string) {
  const file = join(folder, "created-parents");
  const info = lstatSync(file, { throwIfNoEntry: false });
  const missing = info?.isFile() ? (await readFile(file, "utf8")).split("\n") : [];
  return async () => {
    for (const [key, relative] of Object.entries(parents).reverse()) {
      if (!missing.includes(key)) continue;
      checkParents(home);
      await rmdir(join(home, relative)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT" && error.code !== "ENOTEMPTY") throw error;
      });
    }
  };
}
