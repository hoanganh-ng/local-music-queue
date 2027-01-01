import { join } from "node:path";

export type Places = ReturnType<typeof placesIn>;

export function placesIn(home: string, runtime: string) {
  const folder = join(home, ".local/share/local-music-queue");
  return {
    folder,
    installing: join(folder, "installing"),
    versions: join(folder, "versions"),
    current: join(folder, "current"),
    previous: join(folder, "previous"),
    switcher: join(folder, "switcher"),
    switchFile: join(folder, "switch.json"),
    lastSwitch: join(folder, "last-switch.json"),
    command: join(home, ".local/bin/mueue"),
    units: join(home, ".config/systemd/user"),
    snapProfile: join(home, "snap/brave/common/local-music-queue"),
    state: join(runtime, "mueue/state.json"),
  };
}
