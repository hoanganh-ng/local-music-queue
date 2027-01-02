import { readState } from "../state-file.ts";
import type { Version } from "../version.ts";

export async function waitUntilReady(options: {
  path: string;
  version: Version;
  limitMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}): Promise<boolean> {
  const { path, version, limitMs, now, sleep } = options;
  const deadline = now() + limitMs;
  for (;;) {
    const state = await readState(path);
    const left = deadline - now();
    if (left < 0) return false;
    if (state?.version === version && state.isReady) return true;
    if (left === 0) return false;
    await sleep(Math.min(500, left));
  }
}
