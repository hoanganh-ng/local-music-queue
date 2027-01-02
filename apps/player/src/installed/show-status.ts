import { readSettings } from "../settings.ts";
import { listOutputs } from "../sound-outputs.ts";
import { readState } from "../state-file.ts";
import { STOP_CODES } from "../stop-reasons.ts";
import type { Version } from "../version.ts";
import type { Command } from "./command.ts";
import type { ServiceView } from "./service.ts";

export const LOG = "journalctl --user -u mueue -n 50";

export async function showStatus(deps: Command, view: ServiceView, version: Version) {
  const { places, print, address } = deps;
  const saved = view.isRunning ? await readState(places.state) : null;
  const state = saved?.version === version ? saved : null;
  const { exitStatus } = view;
  const stopped = "Stopped by you. Start it with: mueue start";
  const lines: [boolean, string][] = [
    [state?.isReady === true && state.cloud.type === "paired", "Running and paired."],
    [state?.isReady === true && state.cloud.type === "pairing", "Running, waiting to be paired."],
    [view.isRunning, "Starting, or waiting for the internet."],
    [!view.isEnabled, stopped],
    [exitStatus === STOP_CODES.outdated, "Stopped. Update it with: mueue update"],
    [exitStatus === STOP_CODES.replaced, "Stopped. Another copy of this player has taken over."],
    [exitStatus === STOP_CODES["no-browser"], "Stopped. Install Brave, then: mueue start"],
    [exitStatus === STOP_CODES["no-screen"], "Stopped. Install xvfb, then: mueue start"],
    [view.isActivating || view.isFailed, "Starting again after a problem."],
    [true, stopped],
  ];
  print(`Mueue player ${version}`);
  for (const [matches, line] of lines) {
    if (!matches) continue;
    print(line);
    break;
  }
  if (state?.cloud.type === "pairing" && state.cloud.code) {
    print(`Pairing code: ${state.cloud.code}. Enter it at ${address}`);
  }
  print(`Sound output: ${await soundOutput(deps)}`);
  print(`Log: ${LOG}`);
}

async function soundOutput({ places, pwDump }: Command) {
  const { output } = await readSettings(places.folder);
  if (output === null) return "same as the computer";
  const outputs = await listOutputs(pwDump);
  if (outputs === null) return output;
  return (
    outputs.find((item) => item.name === output)?.description ??
    `${output}, which is not there now. Sound goes to the computer's own choice.`
  );
}
