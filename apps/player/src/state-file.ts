import { chmod, readFile, rename, writeFile } from "node:fs/promises";
import * as v from "valibot";
import type { PlayerState } from "./main.ts";
import { parseVersion, type Version } from "./version.ts";

export type SavedState = PlayerState & { version: Version };

const cloudShape = v.variant("type", [
  v.object({ type: v.literal("connecting") }),
  v.object({ type: v.literal("pairing"), code: v.string() }),
  v.object({ type: v.literal("paired") }),
]);
const shape = v.object({
  isReady: v.boolean(),
  cloud: cloudShape,
  version: v.string(),
});

export async function writeState(path: string, state: SavedState): Promise<void> {
  const unfinished = `${path}.${process.pid}.part`;
  await writeFile(unfinished, JSON.stringify(state), { mode: 0o600 });
  await chmod(unfinished, 0o600);
  await rename(unfinished, path);
}

export async function readState(path: string): Promise<SavedState | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    const checked = v.safeParse(shape, parsed);
    if (!checked.success) return null;
    const version = parseVersion(checked.output.version);
    if (version === null) return null;
    return { isReady: checked.output.isReady, cloud: checked.output.cloud, version };
  } catch {
    return null;
  }
}
