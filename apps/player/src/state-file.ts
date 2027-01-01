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

const writes = new Map<string, Promise<void>>();

export async function writeState(path: string, state: SavedState): Promise<void> {
  const previous = writes.get(path) ?? Promise.resolve();
  // A failed write must not keep the next one from running.
  const next = previous.catch(() => undefined).then(() => writeNow(path, state));
  writes.set(path, next);
  try {
    await next;
  } finally {
    if (writes.get(path) === next) writes.delete(path);
  }
}

export async function readState(path: string): Promise<SavedState | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    const checked = v.safeParse(shape, parsed);
    if (!checked.success) return null;
    const version = parseVersion(checked.output.version);
    if (version === null) return null;
    if (!isPossible(checked.output)) return null;
    return { isReady: checked.output.isReady, cloud: checked.output.cloud, version };
  } catch {
    return null;
  }
}

async function writeNow(path: string, state: SavedState): Promise<void> {
  const unfinished = `${path}.${process.pid}.part`;
  await writeFile(unfinished, JSON.stringify(v.parse(shape, state)), { mode: 0o600 });
  await chmod(unfinished, 0o600);
  await rename(unfinished, path);
}

function isPossible(state: { isReady: boolean; cloud: SavedState["cloud"] }): boolean {
  if (!state.isReady) return true;
  if (state.cloud.type === "connecting") return false;
  if (state.cloud.type === "pairing" && state.cloud.code === "") return false;
  return true;
}
