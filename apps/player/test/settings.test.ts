import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { readSettings, writeSettings } from "../src/settings.ts";

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function folder(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "lmq-settings-"));
  folders.push(path);
  return path;
}

test("a missing settings file gives the defaults", async () => {
  expect(await readSettings(await folder())).toEqual({
    output: null,
    turnedOnLingering: false,
  });
});

test("a broken settings file gives the defaults", async () => {
  const path = await folder();
  await writeFile(join(path, "settings.json"), "{");
  expect(await readSettings(path)).toEqual({ output: null, turnedOnLingering: false });
  await writeFile(join(path, "settings.json"), JSON.stringify({ output: 1 }));
  expect(await readSettings(path)).toEqual({ output: null, turnedOnLingering: false });
});

test("settings are written beside and renamed, readable by the user only", async () => {
  const path = await folder();
  await writeSettings(path, { output: "alsa_output.room", turnedOnLingering: true });
  expect(await readSettings(path)).toEqual({
    output: "alsa_output.room",
    turnedOnLingering: true,
  });
  expect(JSON.parse(await readFile(join(path, "settings.json"), "utf8"))).toEqual({
    output: "alsa_output.room",
    turnedOnLingering: true,
  });
  expect((await stat(join(path, "settings.json"))).mode & 0o777).toBe(0o600);
});
