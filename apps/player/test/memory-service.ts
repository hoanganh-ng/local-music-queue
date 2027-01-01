import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { Places } from "../src/installed/places.ts";
import type { Service, ServiceView } from "../src/installed/service.ts";
import { finishSwitch } from "../src/installed/switch-version.ts";
import { versionAt } from "../src/installed/versions.ts";
import { waitUntilReady } from "../src/installed/wait-until-ready.ts";
import { writeState } from "../src/state-file.ts";

/** In-memory stand-in for systemd, for switch tests and later the mueue command. */
export type MemoryService = Service & {
  refuseRestart: boolean;
  ready: Set<string>;
  finishOnSwitch: boolean;
  viewState: ServiceView;
};

export function memoryService(places: Places): MemoryService {
  const service: MemoryService = {
    refuseRestart: false,
    ready: new Set(),
    finishOnSwitch: true,
    viewState: {
      isInstalled: true,
      isEnabled: true,
      isRunning: true,
      exitStatus: 0,
      isSwitching: false,
      isActivating: false,
      isFailed: false,
    },
    async view() {
      return { ...service.viewState };
    },
    async reload() {},
    async turnOn() {
      service.viewState = {
        ...service.viewState,
        isInstalled: true,
        isEnabled: true,
        isRunning: true,
      };
      await writeReady(places, service);
    },
    async turnOff() {
      service.viewState = { ...service.viewState, isEnabled: false, isRunning: false };
    },
    async restart() {
      if (service.refuseRestart) {
        service.refuseRestart = false;
        throw new Error("The player could not be restarted.");
      }
      service.viewState = { ...service.viewState, isRunning: true };
      await writeReady(places, service);
    },
    async restartIfRunning() {
      if (!service.viewState.isRunning) return;
      await service.restart();
    },
    async runSwitch() {
      service.viewState = { ...service.viewState, isSwitching: true };
      try {
        if (!service.finishOnSwitch) return;
        let now = 0;
        await finishSwitch({
          places,
          service,
          isReady: (version, limitMs) =>
            waitUntilReady({
              path: places.state,
              version,
              limitMs,
              now: () => now,
              sleep: async (ms) => {
                now += ms;
              },
            }),
        });
      } finally {
        service.viewState = { ...service.viewState, isSwitching: false };
      }
    },
    async remove() {
      service.viewState = {
        isInstalled: false,
        isEnabled: false,
        isRunning: false,
        exitStatus: 0,
        isSwitching: false,
        isActivating: false,
        isFailed: false,
      };
    },
  };
  return service;
}

async function writeReady(places: Places, service: MemoryService): Promise<void> {
  const version = await versionAt(places.current);
  if (version === null) return;
  const isReady = service.ready.has(version);
  await mkdir(dirname(places.state), { recursive: true, mode: 0o700 });
  await writeState(places.state, {
    isReady,
    cloud: isReady ? { type: "paired" } : { type: "connecting" },
    version,
  });
}
