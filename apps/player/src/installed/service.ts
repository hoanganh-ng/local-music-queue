import type { RunProgram } from "../yt-dlp.ts";

export class ServiceQueryError extends Error {}

export type ServiceView = {
  isInstalled: boolean;
  isEnabled: boolean;
  isRunning: boolean;
  isActivating: boolean;
  isFailed: boolean;
  exitStatus: number;
  isSwitching: boolean;
};

export type Service = {
  view(): Promise<ServiceView>;
  reload(): Promise<void>;
  turnOn(): Promise<void>;
  turnOff(): Promise<void>;
  restart(): Promise<void>;
  restartIfRunning(): Promise<void>;
  runSwitch(): Promise<void>;
  remove(units?: readonly string[]): Promise<void>;
};

const QUERY_MS = 12_000;
// Shutdown alone can use the unit's full 30 seconds.
const CHANGE_MS = 60_000;
const SWITCH_MS = 5 * 60_000;

export function systemdService(run: RunProgram): Service {
  async function command(ms: number, ...args: string[]): Promise<void> {
    const result = await run(["--user", ...args], ms);
    if (result.code !== 0) throw new Error(`systemctl ${args[0]} failed.`);
  }

  const restart = () => command(CHANGE_MS, "restart", "mueue");
  return {
    view: () => view(run),
    reload: () => command(CHANGE_MS, "daemon-reload"),
    async turnOn() {
      await command(CHANGE_MS, "enable", "mueue", "mueue-switch");
      await command(CHANGE_MS, "start", "mueue");
    },
    turnOff: () => command(CHANGE_MS, "disable", "--now", "mueue"),
    restart,
    async restartIfRunning() {
      if ((await view(run)).isRunning) await restart();
    },
    runSwitch: () => command(SWITCH_MS, "start", "mueue-switch"),
    remove: (units = ["mueue", "mueue-switch"]) => command(CHANGE_MS, "disable", "--now", ...units),
  };
}

async function view(run: RunProgram): Promise<ServiceView> {
  const player = await show(run, "mueue", "LoadState,ActiveState,UnitFileState,ExecMainStatus");
  const switching = await show(run, "mueue-switch", "LoadState,ActiveState");
  const status = Number(player.get("ExecMainStatus") ?? 0);
  if (!Number.isInteger(status)) throw new ServiceQueryError();
  return {
    isInstalled: player.get("LoadState") === "loaded",
    isEnabled: player.get("UnitFileState") === "enabled",
    isRunning: player.get("ActiveState") === "active",
    isActivating: player.get("ActiveState") === "activating",
    isFailed: player.get("ActiveState") === "failed",
    exitStatus: status,
    isSwitching: ["active", "activating"].includes(switching.get("ActiveState") ?? ""),
  };
}

async function show(run: RunProgram, unit: string, properties: string) {
  const result = await run(["--user", "show", unit, `--property=${properties}`], QUERY_MS).catch(
    () => null,
  );
  if (result?.code !== 0) throw new ServiceQueryError();
  const fields = new Map<string, string>();
  for (const line of result.stdout.split("\n")) {
    const [key, value] = line.split("=");
    if (key && value) fields.set(key, value);
  }
  // Removing the unit file does not stop a running service.
  if (fields.get("LoadState") === "not-found")
    return new Map([["ActiveState", fields.get("ActiveState") ?? ""]]);
  if (properties.split(",").some((key) => !fields.has(key))) throw new ServiceQueryError();
  return fields;
}
