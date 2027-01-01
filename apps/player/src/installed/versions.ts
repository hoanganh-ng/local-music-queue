import * as fs from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseVersion, type Version } from "../version.ts";
import type { Places } from "./places.ts";

export async function versionAt(link: string): Promise<Version | null> {
  const target = await fs.readlink(link).catch(() => null);
  if (target === null) return null;
  const version = parseVersion(basename(target));
  if (version === null) return null;
  const relative = join("versions", version);
  return target === relative || target === resolve(dirname(link), relative) ? version : null;
}

export async function addVersion(places: Places, from: string, version: Version): Promise<void> {
  const destination = join(places.versions, version);
  await fs.mkdir(places.versions, { recursive: true, mode: 0o700 });
  if (await fs.stat(destination, { throwIfNoEntry: false })) return;
  const part = join(places.versions, `.part-${process.pid}`);
  for (const name of await fs.readdir(places.versions)) {
    if (/^\.part-\d+$/.test(name))
      await fs.rm(join(places.versions, name), { recursive: true, force: true });
  }
  try {
    await fs.mkdir(part, { mode: 0o700 });
    await fs.cp(from, part, { recursive: true });
    for (const entry of await fs.readdir(part, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = await fs.open(join(entry.parentPath, entry.name), "r");
      try {
        await file.sync();
      } finally {
        await file.close();
      }
    }
    await fs.rename(part, destination);
  } catch (error) {
    await fs.rm(part, { recursive: true, force: true });
    throw error;
  }
}

export async function pointTo(
  link: string,
  target: string,
  files: Pick<typeof fs, "rm" | "symlink" | "rename"> = fs,
): Promise<void> {
  const part = `${link}.part`;
  // A previous attempt may have stopped just before the rename.
  await files.rm(part, { force: true });
  await files.symlink(target, part);
  await files.rename(part, link);
}

export async function keepOnly(
  places: Places,
  versions: readonly Version[],
  files: Pick<typeof fs, "rm"> = fs,
): Promise<void> {
  for (const name of await fs.readdir(places.versions)) {
    const version = parseVersion(name);
    if (version !== null && !versions.includes(version)) {
      await files.rm(join(places.versions, version), { recursive: true, force: true });
    }
  }
}
