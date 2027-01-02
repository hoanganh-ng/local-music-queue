import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished, vi } from "vitest";
import { command, type Inputs } from "../src/installed/command.ts";
import { placesIn } from "../src/installed/places.ts";
import { parseVersion } from "../src/version.ts";
import { Clock } from "./clock.ts";
import { memoryService } from "./memory-service.ts";

export function version(text: string) {
  const parsed = parseVersion(text);
  if (!parsed) throw new Error("Bad fixture version");
  return parsed;
}

const ok = { code: 0, stdout: "" };

export async function commandHome(name = "a home") {
  const root = await mkdtemp(join(tmpdir(), "lmq-command-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const home = join(root, name);
  const proc = join(root, "proc");
  const source = join(root, "release");
  const runtime = join(root, "run");
  const places = placesIn(home, runtime);
  for (const folder of [home, proc, source, dirname(places.state)])
    await mkdir(folder, { recursive: true });
  const files = {
    mueue: "#!/bin/sh\n# mueue: copied to ~/.local/bin by the first installation\n",
    "mueue.service": "[Unit]\nDescription=Mueue player\n",
    "mueue-switch.service": "[Unit]\nDescription=Mueue player, finishing an update\n",
    "program.js": "program.js",
  };
  for (const [file, body] of Object.entries(files)) {
    await writeFile(join(source, file), body, { mode: 0o755 });
  }
  await writeFile(join(source, "version"), "0.1.0\n");
  const service = memoryService(places);
  Object.assign(service.viewState, { isInstalled: false, isRunning: false, isEnabled: false });
  service.ready.add("0.1.0");
  const clock = new Clock();
  const lines: string[] = [];
  const controller = new AbortController();
  const loginctl = vi.fn(async (args: readonly string[]) =>
    args.includes("show-user") ? { code: 0, stdout: "no\n" } : ok,
  );
  const ask = vi.fn(async (_prompt: string): Promise<string | null> => null);
  const systemctl = vi.fn(async (_args: readonly string[]) => ok);
  const request = vi.fn<typeof fetch>(async () => {
    throw new Error("Unexpected download");
  });
  const inputs: Inputs = {
    home,
    proc,
    runtime,
    source,
    version: version("0.1.0"),
    user: "owner",
    path: dirname(places.command),
    address: "https://room.example",
    base: "https://releases.example",
    service,
    loginctl,
    systemctl,
    ask,
    fetch: request,
    arch: "x64",
    tar: async () => ({ code: 1, stdout: "" }),
    pwDump: async () => ({ code: 0, stdout: "[]" }),
    startPlayer: async () => {
      throw new Error("Unexpected player");
    },
    signal: controller.signal,
    now: clock.now,
    later: clock.later,
    sleep: async (ms) => clock.advance(ms),
  };
  const run = (...args: string[]) => {
    lines.length = 0;
    return command(
      args,
      1000,
      (line) => lines.push(line),
      async () => inputs,
    );
  };
  const owner = (...args: string[]) => run("owner", ...args);
  return {
    root,
    home,
    proc,
    source,
    places,
    service,
    lines,
    run,
    owner,
    inputs,
    controller,
    clock,
    loginctl,
    ask,
    systemctl,
    request,
  };
}
