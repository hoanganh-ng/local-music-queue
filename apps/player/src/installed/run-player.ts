import type { PlayerState } from "../main.ts";
import { readSettings } from "../settings.ts";
import { writeState } from "../state-file.ts";
import type { Command } from "./command.ts";

export async function runPlayer(deps: Command): Promise<number> {
  const { places, home, address, proc, print, signal, version } = deps;
  const { output } = await readSettings(places.folder);
  let exit: (code: number) => void = () => undefined;
  const ended = new Promise<number>((resolve) => {
    exit = resolve;
  });
  let saved = Promise.resolve();
  const reset = resetAfterMinute(deps);
  function onState(state: PlayerState) {
    saved = writeState(places.state, { ...state, version }).catch(() =>
      print("Could not save the player state."),
    );
    reset(state.isReady);
  }
  const halt = () => exit(0);
  signal.addEventListener("abort", halt);
  try {
    if (signal.aborted) return 0;
    const player = await deps.startPlayer({ home, address, proc, print, output, onState, exit });
    const code = await ended;
    await player.stop();
    await saved;
    return code;
  } finally {
    signal.removeEventListener("abort", halt);
    reset(false);
  }
}

function resetAfterMinute({ later, systemctl }: Command) {
  let cancel: (() => void) | undefined;
  let done = false;
  return (ready: boolean) => {
    if (!ready) {
      cancel?.();
      cancel = undefined;
    } else if (!done && !cancel) {
      cancel = later(60_000, () => {
        done = true;
        // A systemd problem must not interrupt a song.
        void systemctl(["--user", "reset-failed", "mueue"]).catch(() => undefined);
      });
    }
  };
}
