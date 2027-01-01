import { mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isNewer, type Version } from "../version.ts";
import type { Command } from "./command.ts";
import { newestVersion, releases } from "./releases.ts";
import { LOG } from "./show-status.ts";
import { beginSwitch } from "./switch-version.ts";
import { addVersion, versionAt } from "./versions.ts";

export async function update(deps: Command, unpacked?: Version) {
  const { places, fetch, base, print } = deps;
  const from = await versionAt(places.current);
  if (!from) throw new Error("No installed version.");
  const to = unpacked ?? (await newestVersion(fetch, base));
  if (!isNewer(to, from)) {
    print(`This is already the newest version, ${from}.`);
    return 0;
  }
  if (unpacked) await addVersion(places, deps.source, to);
  else await addRelease(deps, to);
  return switchTo(deps, to);
}

async function addRelease({ places, fetch, base, tar, arch }: Command, version: Version) {
  // The command lock means no other download is using these folders.
  for (const entry of await readdir(places.versions, { withFileTypes: true })) {
    if (entry.isDirectory() && /^\.download-[a-zA-Z0-9]{6}$/.test(entry.name))
      await rm(join(places.versions, entry.name), { recursive: true, force: true });
  }
  const temporary = await mkdtemp(join(places.versions, ".download-"));
  try {
    const into = join(temporary, "unpacked");
    await releases(arch, tar).download(fetch, base, version, into);
    await addVersion(places, into, version);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function back(deps: Command) {
  const previous = await versionAt(deps.places.previous);
  if (!previous) {
    deps.print("There is no earlier version here.");
    return 1;
  }
  return switchTo(deps, previous);
}

async function switchTo({ places, service, print }: Command, target: Version) {
  const { outcome, from, to } = await beginSwitch(places, service, target);
  if (outcome === "switched") {
    print(`Updated to ${to}.`);
    return 0;
  }
  if (outcome === "returned") {
    print(`${to} did not start. ${from} is running again. To see why: ${LOG}`);
  } else {
    print(`Neither ${to} nor ${from} started. To see why: ${LOG} Then try: mueue update`);
  }
  return 1;
}
