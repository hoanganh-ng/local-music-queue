import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { readState, writeState } from "../src/state-file.ts";
import { parseVersion } from "../src/version.ts";

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function folder(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "lmq-state-"));
  folders.push(path);
  return path;
}

function version() {
  const parsed = parseVersion("0.1.0");
  if (parsed === null) throw new Error("Expected a version");
  return parsed;
}

test("a state file is readable by its user only", async () => {
  const path = join(await folder(), "state.json");
  await writeState(path, {
    isReady: true,
    cloud: { type: "pairing", code: "ABC23467" },
    version: version(),
  });
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  expect(await readState(path)).toEqual({
    isReady: true,
    cloud: { type: "pairing", code: "ABC23467" },
    version: "0.1.0",
  });
  const saved = await readFile(path, "utf8");
  expect(saved).toContain("ABC23467");
  expect(saved).not.toMatch(/secret/i);
});

test("a missing or broken state file gives null", async () => {
  const dir = await folder();
  expect(await readState(join(dir, "state.json"))).toBeNull();
  await writeFile(join(dir, "state.json"), "{");
  expect(await readState(join(dir, "state.json"))).toBeNull();
  await writeFile(
    join(dir, "state.json"),
    JSON.stringify({ isReady: true, cloud: { type: "paired" }, version: "1.2" }),
  );
  expect(await readState(join(dir, "state.json"))).toBeNull();
});
