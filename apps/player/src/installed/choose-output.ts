import { readSettings, writeSettings } from "../settings.ts";
import { listOutputs } from "../sound-outputs.ts";
import type { Command } from "./command.ts";

export async function chooseOutput({ places, service, pwDump, ask, print }: Command) {
  const outputs = (await listOutputs(pwDump)) ?? [];
  print("1. Same as the computer");
  for (const [index, item] of outputs.entries()) print(`${index + 2}. ${item.description}`);
  const answer = await ask("Choose a number:");
  if (!answer || !/^\d+$/.test(answer)) return 0;
  const number = Number(answer);
  const output = number === 1 ? null : outputs[number - 2]?.name;
  if (output === undefined) return 0;
  const settings = await readSettings(places.folder);
  await writeSettings(places.folder, { ...settings, output });
  await service.restartIfRunning();
  return 0;
}
