import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { playId } from "@lmq/core/domain/ids.ts";
import { afterEach, expect, test } from "vitest";
import { AskedSong } from "../src/asked-song.ts";

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) {
    await chmod(folder, 0o700).catch(() => undefined);
    await rm(folder, { recursive: true, force: true });
  }
});

async function folder(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "lmq-asked-"));
  folders.push(path);
  return path;
}

test("the first ask is kept and given again for the same play", async () => {
  const path = await folder();
  const asked = new AskedSong(path);
  expect(asked.firstAskedAt(playId("A"), 1_000)).toBe(1_000);
  expect(asked.firstAskedAt(playId("A"), 5_000)).toBe(1_000);
  expect(JSON.parse(await readFile(join(path, "asked.json"), "utf8"))).toEqual({
    play: "A",
    at: 1_000,
  });
});

test("asked.json is readable by its user only", async () => {
  const path = await folder();
  new AskedSong(path).firstAskedAt(playId("A"), 1_000);
  expect((await stat(join(path, "asked.json"))).mode & 0o777).toBe(0o600);
});

test("another play replaces the one kept", async () => {
  const path = await folder();
  const asked = new AskedSong(path);
  asked.firstAskedAt(playId("A"), 1_000);
  expect(asked.firstAskedAt(playId("B"), 2_000)).toBe(2_000);
  expect(asked.firstAskedAt(playId("A"), 3_000)).toBe(3_000);
});

test("a missing file counts as first asked now", async () => {
  const path = await folder();
  expect(new AskedSong(path).firstAskedAt(playId("A"), 4_000)).toBe(4_000);
});

test("a broken file counts as first asked now", async () => {
  const path = await folder();
  await writeFile(join(path, "asked.json"), "{");
  expect(new AskedSong(path).firstAskedAt(playId("A"), 4_000)).toBe(4_000);
});

test("a time in the future counts as first asked now", async () => {
  const path = await folder();
  await writeFile(join(path, "asked.json"), JSON.stringify({ play: "A", at: 9_000 }));
  expect(new AskedSong(path).firstAskedAt(playId("A"), 4_000)).toBe(4_000);
});

test("a file that cannot be written still counts as first asked now", async () => {
  const path = await folder();
  await chmod(path, 0o500);
  expect(new AskedSong(path).firstAskedAt(playId("A"), 4_000)).toBe(4_000);
});

test("started forgets the play so the next ask is now", async () => {
  const path = await folder();
  const asked = new AskedSong(path);
  asked.firstAskedAt(playId("A"), 1_000);
  asked.started(playId("A"));
  expect(asked.firstAskedAt(playId("A"), 8_000)).toBe(8_000);
});

test("a failure does not forget the play", async () => {
  const path = await folder();
  const asked = new AskedSong(path);
  asked.firstAskedAt(playId("A"), 1_000);
  expect(new AskedSong(path).firstAskedAt(playId("A"), 8_000)).toBe(1_000);
});
