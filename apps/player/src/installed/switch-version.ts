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
  // A previous attempt may have had the same two versions.
  await fs.rm(places.lastSwitch, { force: true });
  await save(places, { from, to, step: "trying" }, fs);
  await service.runSwitch();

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
  const spare = `${places.current}.old`;
  if (record.step === "trying") {
    // A full disk must not stop us putting the old link back.
    if ((await versionAt(spare)) !== from) await pointTo(spare, join("versions", from), files);
    if ((await versionAt(places.current)) !== to)
      await pointTo(places.current, join("versions", to), files);
    record.step = (await restart(deps, to)) ? "switched" : "returning";
    try {
      await save(places, record, files);
    } catch (error) {
      // A failed save can wait until the old player has restarted.
      if (record.step !== "returning") throw error;
    }
  }
  if (record.step === "returning") {
    if ((await versionAt(places.current)) !== from) await files.rename(spare, places.current);
    record.step = (await restart(deps, from)) ? "returned" : "neither";
    await save(places, record, files);
  }

  // Once a decision is on disk, a later start only has to finish the cleanup.
  if (record.step === "switched") {
    if ((await versionAt(places.previous)) !== from) await files.rename(spare, places.previous);
    await keepOnly(places, [from, to], files);
  } else if ((await versionAt(places.previous)) !== to) {
    await files.rm(join(places.versions, to), { recursive: true, force: true });
  }
  await files.rename(places.switchFile, places.lastSwitch);
}

async function restart(deps: Dependencies, version: Version): Promise<boolean> {
  const { places, files = fs } = deps;
  // If old state survives, still restart the player but don't trust its state.
  const cleared = await files.rm(places.state, { force: true }).then(
    () => true,
    () => false,
  );
  try {
    await deps.service.restart();
  } catch {
    return false;
  }
  return cleared && deps.isReady(version, READY_MS);
}

async function save(places: Places, record: SwitchRecord, files: SwitchFiles): Promise<void> {
  const part = `${places.switchFile}.part`;
  await files.writeFile(part, JSON.stringify(record), { mode: 0o600, flush: true });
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
