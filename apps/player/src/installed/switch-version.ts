import * as fs from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";
import { parseVersion, type Version } from "../version.ts";
import type { Places } from "./places.ts";
import type { Service } from "./service.ts";
import { keepOnly, pointTo, versionAt } from "./versions.ts";

const READY_MS = 60_000;
const shape = v.object({
  from: v.string(),
  to: v.string(),
  step: v.picklist(["trying", "returning", "switched", "returned", "neither"]),
});

export type SwitchRecord = {
  from: Version;
  to: Version;
  step: v.InferOutput<typeof shape>["step"];
};

export type SwitchResult = {
  outcome: "switched" | "returned" | "neither";
  from: Version;
  to: Version;
};

export type SwitchFiles = Pick<typeof fs, "writeFile" | "rename" | "symlink" | "rm">;
type Dependencies = {
  places: Places;
  service: Service;
  isReady: (version: Version, limitMs: number) => Promise<boolean>;
  files?: SwitchFiles;
};

export async function beginSwitch(
  places: Places,
  service: Service,
  to: Version,
): Promise<SwitchResult> {
  const from = await versionAt(places.current);
  if (from === null || from === to) throw new Error("Expected two different versions.");
  await pointTo(places.switcher, join("versions", from));
  await save(places, { from, to, step: "trying" }, fs);
  await service.runSwitch();

  // A previous attempt may have had the same two versions.
  const pending = await fs.stat(places.switchFile, { throwIfNoEntry: false });
  const last = await readRecord(places.lastSwitch);
  if (
    pending ||
    last?.from !== from ||
    last.to !== to ||
    last.step === "trying" ||
    last.step === "returning"
  ) {
    throw new Error("The switch did not finish.");
  }
  return { from, to, outcome: last.step };
}

export async function finishSwitch(deps: Dependencies): Promise<void> {
  const { places, files = fs } = deps;
  const record = await readRecord(places.switchFile);
  if (record === null) {
    await files.rm(places.switchFile, { force: true });
    return;
  }
  const { from, to } = record;
  if (record.step === "trying") {
    record.step = (await tryVersion(deps, to)) ? "switched" : "returning";
    await save(places, record, files);
  }
  if (record.step === "returning") {
    record.step = (await tryVersion(deps, from)) ? "returned" : "neither";
    await save(places, record, files);
  }

  // Once a decision is on disk, a later start only has to finish the cleanup.
  if (record.step === "switched") {
    await pointTo(places.previous, join("versions", from), files);
    await keepOnly(places, [from, to], files);
  } else if ((await versionAt(places.previous)) !== to) {
    await files.rm(join(places.versions, to), { recursive: true, force: true });
  }
  await files.rename(places.switchFile, places.lastSwitch);
}

async function tryVersion(deps: Dependencies, version: Version): Promise<boolean> {
  await pointTo(deps.places.current, join("versions", version), deps.files);
  try {
    await deps.service.restart();
  } catch {
    return false;
  }
  return deps.isReady(version, READY_MS);
}

async function save(places: Places, record: SwitchRecord, files: SwitchFiles): Promise<void> {
  const part = `${places.switchFile}.part`;
  await files.writeFile(part, JSON.stringify(record), { mode: 0o600 });
  await files.rename(part, places.switchFile);
}

async function readRecord(path: string): Promise<SwitchRecord | null> {
  try {
    const data: unknown = JSON.parse(await fs.readFile(path, "utf8"));
    const checked = v.safeParse(shape, data);
    if (!checked.success) return null;
    const from = parseVersion(checked.output.from);
    const to = parseVersion(checked.output.to);
    if (from === null || to === null || from === to) return null;
    return { from, to, step: checked.output.step };
  } catch {
    return null;
  }
}
