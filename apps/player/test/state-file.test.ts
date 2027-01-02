import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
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

test("two writes at once both finish and the last state survives", async () => {
  const path = join(await folder(), "state.json");
  const first = writeState(path, {
    isReady: false,
    cloud: { type: "connecting" },
    version: version(),
  });
  const second = writeState(path, {
    isReady: true,
    cloud: { type: "paired" },
    version: version(),
  });
  await Promise.all([first, second]);
  expect(await readState(path)).toEqual({
    isReady: true,
    cloud: { type: "paired" },
    version: "0.1.0",
  });
});

test("a failed write does not stop the next one", async () => {
  const dir = await folder();
  const path = join(dir, "state.json");
  await mkdir(path);
  await expect(
    writeState(path, {
      isReady: false,
      cloud: { type: "connecting" },
      version: version(),
    }),
  ).rejects.toThrow();
  await rm(path, { recursive: true, force: true });
  await writeState(path, {
    isReady: true,
    cloud: { type: "paired" },
    version: version(),
  });
  expect(await readState(path)).toEqual({
    isReady: true,
    cloud: { type: "paired" },
    version: "0.1.0",
  });
});

test("a ready state that is still connecting is refused", async () => {
  const path = join(await folder(), "state.json");
  await writeFile(
    path,
    JSON.stringify({ isReady: true, cloud: { type: "connecting" }, version: "0.1.0" }),
  );
  expect(await readState(path)).toBeNull();
});

test("a ready pairing with an empty code is refused", async () => {
  const path = join(await folder(), "state.json");
  await writeFile(
    path,
    JSON.stringify({
      isReady: true,
      cloud: { type: "pairing", code: "" },
      version: "0.1.0",
    }),
  );
  expect(await readState(path)).toBeNull();
});

test("an unready paired state is kept", async () => {
  const path = join(await folder(), "state.json");
  await writeState(path, {
    isReady: false,
    cloud: { type: "paired" },
    version: version(),
  });
  expect(await readState(path)).toEqual({
    isReady: false,
    cloud: { type: "paired" },
    version: "0.1.0",
  });
});

test("the writer keeps only the fields of its shape", async () => {
  const path = join(await folder(), "state.json");
  const extra = {
    isReady: true,
    cloud: { type: "paired" as const, secret: "dummy-secret" },
    version: version(),
    secret: "dummy-secret",
  };
  await writeState(path, extra);
  const saved = await readFile(path, "utf8");
  expect(saved).not.toContain("dummy-secret");
  expect(JSON.parse(saved)).toEqual({
    isReady: true,
    cloud: { type: "paired" },
    version: "0.1.0",
  });
});

test("a write already waiting when the first one fails still runs", async () => {
  const path = join(await folder(), "state.json");
  const first = writeState(path, {
    get isReady(): boolean {
      throw new Error("Cannot read state");
    },
    cloud: { type: "connecting" },
    version: version(),
  });
  const next = { isReady: true, cloud: { type: "paired" as const }, version: version() };
  await Promise.all([expect(first).rejects.toThrow("Cannot read state"), writeState(path, next)]);
  expect(await readState(path)).toEqual(next);
});
