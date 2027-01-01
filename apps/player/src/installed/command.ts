import type { PlayerState } from "../main.ts";
import type { Version } from "../version.ts";
import type { RunProgram } from "../yt-dlp.ts";
import { chooseOutput } from "./choose-output.ts";
import { install, STOPPED } from "./install.ts";
import { clearInstallationMarker } from "./installation-paths.ts";
import { type Places, placesIn } from "./places.ts";
import { runPlayer } from "./run-player.ts";
import { type Service, ServiceQueryError } from "./service.ts";
import { showStatus } from "./show-status.ts";
import { finishSwitch } from "./switch-version.ts";
import { uninstall } from "./uninstall.ts";
import { back, update } from "./update.ts";
import { waitUntilReady } from "./wait-until-ready.ts";

export type Inputs = {
  home: string;
  runtime: string;
  proc: string;
  source: string;
  version: Version;
  user: string;
  path: string;
  address: string;
  base: string;
  arch: string;
  service: Service;
  loginctl: RunProgram;
  systemctl: RunProgram;
  pwDump: RunProgram;
  tar: RunProgram;
  fetch: typeof globalThis.fetch;
  ask: (question: string) => Promise<string | null>;
  startPlayer: (options: {
    home: string;
    address: string;
    proc: string;
    print: (text: string) => void;
    exit: (code: number) => void;
    output: string | null;
    onState: (state: PlayerState) => void;
  }) => Promise<{ stop(): Promise<void> }>;
  signal: AbortSignal;
  now: () => number;
  later: (ms: number, run: () => void) => () => void;
  sleep: (ms: number) => Promise<void>;
};

export type Command = Inputs & {
  places: Places;
  print: (text: string) => void;
  isReady: (version: Version, limitMs: number) => Promise<boolean>;
};

const help = {
  status: "Show the player, pairing and sound output.",
  update: "Install the newest version.",
  back: "Go back to the previous version.",
  sound: "Choose a sound output.",
  stop: "Stop the player until you start it again.",
  start: "Start the player and keep it on.",
  uninstall: "Remove the player from this computer.",
};

type Action = "install" | "run" | "switch" | keyof typeof help;

function action(args: readonly string[]): Action | null {
  const [mode, word = "status"] = args;
  if (args.length === 1 && (mode === "install" || mode === "run" || mode === "switch")) return mode;
  if (mode === "owner" && args.length <= 2 && Object.hasOwn(help, word))
    return word as keyof typeof help;
  return null;
}

export async function command(
  args: readonly string[],
  uid: number,
  print: (text: string) => void,
  open: () => Promise<Inputs>,
): Promise<number> {
  if (uid === 0) {
    print("Run this as yourself, not as root.");
    return 1;
  }
  const chosen = action(args);
  if (chosen === null) {
    for (const [word, description] of Object.entries(help)) print(`mueue ${word}  ${description}`);
    return 2;
  }
  try {
    const inputs = await open();
    const { home, runtime, now, sleep } = inputs;
    const places = placesIn(home, runtime);
    return await execute(chosen, {
      ...inputs,
      places,
      print,
      isReady: (version, limitMs) =>
        waitUntilReady({ path: places.state, version, limitMs, now, sleep }),
    });
  } catch (error) {
    // System errors can include a private address or the contents of a file.
    if (error instanceof ServiceQueryError)
      print("Could not ask systemd about the player. Try again in a minute.");
    else print(`Could not finish ${chosen}. Try again.`);
    return 1;
  }
}

async function execute(chosen: Action, deps: Command): Promise<number> {
  const { service, print } = deps;
  if (chosen === "run") return runPlayer(deps);
  if (chosen === "switch") {
    await finishSwitch(deps);
    return 0;
  }
  const view = await service.view();
  if (chosen === "status") {
    await showStatus(deps, view, deps.version);
    return 0;
  }
  if (view.isSwitching) {
    print("An update is running. Try again in a minute.");
    return 1;
  }
  if (!view.isEnabled && (chosen === "update" || chosen === "back")) {
    print(STOPPED);
    return 1;
  }
  switch (chosen) {
    case "install":
      return install(deps, view);
    case "update":
      return update(deps);
    case "back":
      return back(deps);
    case "sound":
      return chooseOutput(deps);
    case "uninstall":
      return uninstall(deps);
    case "stop":
      await service.turnOff();
      await clearInstallationMarker(deps.home, deps.places);
      return 0;
    case "start":
      await service.turnOn();
      return 0;
  }
}
