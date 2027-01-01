import { existsSync, promises as fs } from "node:fs";
import { mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { placesIn } from "../src/installed/places.ts";
import { addVersion, keepOnly, pointTo, versionAt } from "../src/installed/versions.ts";
import { parseVersion, type Version } from "../src/version.ts";

const roots: string[] = [];

vi.mock(import("node:fs/promises"), async (original) => {
  const fs = await original();
  return { ...fs, open: vi.fn(fs.open) };
});

afterEach(async () => {
  vi.mocked(open).mockReset();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

function version(text: string): Version {
  const parsed = parseVersion(text);
  if (parsed === null) throw new Error("Expected a version");
  return parsed;
}

async function home(): Promise<{
  places: ReturnType<typeof placesIn>;
  root: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "lmq-versions-"));
  roots.push(root);
  const folder = join(root, "a home");
  await mkdir(folder);
  return { places: placesIn(folder, join(root, "run")), root };
}

test("a link names its version only after parseVersion", async () => {
  const { places } = await home();
  await mkdir(places.versions, { recursive: true });
  await mkdir(join(places.versions, "0.1.0"));
  await pointTo(places.current, "versions/0.1.0");
  expect(await versionAt(places.current)).toBe("0.1.0");
  await pointTo(places.current, "versions/../x");
  expect(await versionAt(places.current)).toBeNull();
  expect(await versionAt(join(places.folder, "missing"))).toBeNull();
});

test("a copy that fails leaves neither a version nor a .part folder", async () => {
  const { places, root } = await home();
  await mkdir(places.folder, { recursive: true });
  await expect(addVersion(places, join(root, "missing"), version("0.2.0"))).rejects.toThrow();
  expect(await readdir(places.versions).catch(() => [])).toEqual([]);
});

test("a new copy clears interrupted copies from other processes before it starts", async () => {
  const { places, root } = await home();
  const abandoned = join(places.versions, `.part-${process.pid + 1}`);
  await mkdir(abandoned, { recursive: true });
  await writeFile(join(abandoned, "node"), "unfinished");
  await mkdir(join(places.versions, ".part-keep"));
  await expect(addVersion(places, join(root, "missing"), version("0.2.0"))).rejects.toThrow();
  expect(await readdir(places.versions)).toEqual([".part-keep"]);
});

test("each copied file is flushed before the version gets its name", async () => {
  const { places, root } = await home();
  const from = join(root, "download");
  await mkdir(from);
  for (const name of ["node", "program.js"]) await writeFile(join(from, name), name);
  const flushed: string[] = [];
  vi.mocked(open).mockImplementation(async (path, flags) => {
    const file = await fs.open(path, flags);
    const sync = file.sync.bind(file);
    vi.spyOn(file, "sync").mockImplementation(async () => {
      await sync();
      expect(existsSync(join(places.versions, "0.2.0"))).toBe(false);
      flushed.push(String(path));
    });
    return file;
  });
  await addVersion(places, from, version("0.2.0"));
  const part = join(places.versions, `.part-${process.pid}`);
  expect(flushed.sort()).toEqual([join(part, "node"), join(part, "program.js")]);
});

test("a version folder that already exists is left as it is", async () => {
  const { places, root } = await home();
  const from = join(root, "download");
  await mkdir(from);
  await writeFile(join(from, "program.js"), "new");
  await mkdir(join(places.versions, "0.2.0"), { recursive: true });
  await writeFile(join(places.versions, "0.2.0", "program.js"), "old");
  await addVersion(places, from, version("0.2.0"));
  expect(await readFile(join(places.versions, "0.2.0", "program.js"), "utf8")).toBe("old");
});

test("addVersion copies beside and renames, so a named folder is complete", async () => {
  const { places, root } = await home();
  const from = join(root, "download");
  await mkdir(from);
  await writeFile(join(from, "program.js"), "body");
  await addVersion(places, from, version("0.2.0"));
  expect(await readFile(join(places.versions, "0.2.0", "program.js"), "utf8")).toBe("body");
  expect((await readdir(places.versions)).filter((name) => name.startsWith(".part"))).toEqual([]);
});

test("pointTo replaces the link in one step", async () => {
  const { places } = await home();
  await mkdir(places.folder, { recursive: true });
  await pointTo(places.current, "versions/0.1.0");
  await pointTo(places.current, "versions/0.2.0");
  expect(await versionAt(places.current)).toBe("0.2.0");
});

test("keepOnly removes every version that is not named", async () => {
  const { places } = await home();
  await mkdir(join(places.versions, "0.1.0"), { recursive: true });
  await mkdir(join(places.versions, "0.2.0"));
  await mkdir(join(places.versions, "0.3.0"));
  await keepOnly(places, [version("0.2.0"), version("0.1.0")]);
  expect((await readdir(places.versions)).sort()).toEqual(["0.1.0", "0.2.0"]);
});

test("a valid-looking basename outside versions is not a version link", async () => {
  const { places } = await home();
  await mkdir(places.folder, { recursive: true });
  await pointTo(places.current, "../elsewhere/0.2.0");
  expect(await versionAt(places.current)).toBeNull();
  await pointTo(places.current, join(places.versions, "0.1.0"));
  expect(await versionAt(places.current)).toBe("0.1.0");
});

test("a copy that fails inside the folder removes the partial copy", async () => {
  const { places, root } = await home();
  const from = join(root, "download");
  await mkdir(from);
  await writeFile(join(from, "node"), "body", { mode: 0 });
  await expect(addVersion(places, from, version("0.2.0"))).rejects.toThrow();
  expect(await readdir(places.versions)).toEqual([]);
});

test("a single file cannot be installed as a version folder", async () => {
  const { places, root } = await home();
  const from = join(root, "download");
  await writeFile(from, "unfinished");
  await expect(addVersion(places, from, version("0.2.0"))).rejects.toThrow();
  expect(await readdir(places.versions)).toEqual([]);
});
