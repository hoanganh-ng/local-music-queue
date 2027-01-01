import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { waitUntilReady } from "../src/installed/wait-until-ready.ts";
import { writeState } from "../src/state-file.ts";
import { parseVersion, type Version } from "../src/version.ts";

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

function version(text: string): Version {
  const parsed = parseVersion(text);
  if (parsed === null) throw new Error("Expected a version");
  return parsed;
}

async function statePath(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "lmq-ready-"));
  roots.push(root);
  const folder = join(root, "mueue");
  await mkdir(folder);
  return join(folder, "state.json");
}

test("a switch does not take an older state file for the new version's", async () => {
  const path = await statePath();
  await writeState(path, {
    isReady: true,
    cloud: { type: "paired" },
    version: version("0.1.0"),
  });
  let now = 0;
  const ready = await waitUntilReady({
    path,
    version: version("0.2.0"),
    limitMs: 1_000,
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
  });
  expect(ready).toBe(false);
});

test("the matching version is ready once the state file says so", async () => {
  const path = await statePath();
  let now = 0;
  let looks = 0;
  const ready = await waitUntilReady({
    path,
    version: version("0.2.0"),
    limitMs: 2_000,
    now: () => now,
    sleep: async (ms) => {
      now += ms;
      looks += 1;
      if (looks === 1) {
        await writeState(path, {
          isReady: true,
          cloud: { type: "paired" },
          version: version("0.2.0"),
        });
      }
    },
  });
  expect(ready).toBe(true);
  expect(looks).toBeGreaterThan(0);
});

test("an unready match is checked every half second up to the limit", async () => {
  const path = await statePath();
  const wanted = version("0.2.0");
  await writeState(path, { version: wanted, isReady: false, cloud: { type: "paired" } });
  let now = 10;
  const waits: number[] = [];
  const ready = await waitUntilReady({
    path,
    version: wanted,
    limitMs: 1_125,
    now: () => now,
    sleep: async (ms) => {
      waits.push(ms);
      now += ms;
    },
  });
  expect(ready).toBe(false);
  expect(waits).toEqual([500, 500, 125]);
});
