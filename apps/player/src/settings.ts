import { readFile } from "node:fs/promises";
import { join } from "node:path";
import * as v from "valibot";
import { canUseOutput } from "./sound-outputs.ts";
import { writePrivateFile } from "./write-private-file.ts";

export type Settings = { output: string | null; turnedOnLingering: boolean };

const DEFAULTS: Settings = { output: null, turnedOnLingering: false };
const FILE = "settings.json";
const shape = v.object({
  output: v.nullable(v.pipe(v.string(), v.check(canUseOutput))),
  turnedOnLingering: v.boolean(),
});

export async function readSettings(folder: string): Promise<Settings> {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(folder, FILE), "utf8"));
    const checked = v.safeParse(shape, parsed);
    return checked.success ? checked.output : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export async function writeSettings(folder: string, settings: Settings): Promise<void> {
  await writePrivateFile(join(folder, FILE), JSON.stringify(settings));
}
