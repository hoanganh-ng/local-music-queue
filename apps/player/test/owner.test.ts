import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { expect, test, vi } from "vitest";
import { systemdService } from "../src/installed/service.ts";
import { readSettings, writeSettings } from "../src/settings.ts";
import { readState, writeState } from "../src/state-file.ts";
import { commandHome, version } from "./command-home.ts";
import { until } from "./stand-in-server.ts";

test("a failed systemd query gives the owner one line and stops the command", async () => {
  const { inputs, run, lines, loginctl } = await commandHome();
  inputs.service = systemdService(async () => ({ code: 1, stdout: "" }));
  for (const args of [["owner"], ["owner", "update"], ["install"]]) {
    expect(await run(...args)).toBe(1);
    expect(lines).toEqual(["Could not ask systemd about the player. Try again in a minute."]);
  }
  expect(loginctl).not.toHaveBeenCalled();
});

test("a stopped player is not updated, taken back or installed over", async () => {
  const { run, owner, request, lines, service } = await commandHome();
  await run("install");
  expect(await owner("stop")).toBe(0);
  expect(service.viewState).toMatchObject({ isEnabled: false, isRunning: false });
  for (const args of [["install"], ["owner", "update"], ["owner", "back"]]) {
    expect(await run(...args)).toBe(1);
    expect(lines).toEqual(["The player is stopped. Start it first: mueue start"]);
  }
  expect(request).not.toHaveBeenCalled();
  expect(await owner("start")).toBe(0);
  expect(service.viewState).toMatchObject({ isEnabled: true, isRunning: true });
});

test("while a switch runs the owner's commands but status refuse, and run and switch do not", async () => {
  const { run, owner, service, places, inputs, lines, ask } = await commandHome();
  service.viewState.isSwitching = true;
  for (const word of ["install", "stop", "start", "back", "sound", "update", "uninstall"]) {
    expect(await run(...(word === "install" ? [word] : ["owner", word]))).toBe(1);
    expect(lines).toEqual(["An update is running. Try again in a minute."]);
  }
  expect(ask).not.toHaveBeenCalled();
  expect(await owner("status")).toBe(0);
  expect(await owner()).toBe(0);
  const view = vi.spyOn(service, "view");
  inputs.startPlayer = async ({ exit }) => {
    exit(21);
    return { stop: async () => {} };
  };
  expect(await run("run")).toBe(21);
  await mkdir(places.versions, { recursive: true });
  await writeFile(
    places.switchFile,
    JSON.stringify({ from: "0.1.0", to: "0.2.0", step: "trying" }),
  );
  service.ready.add("0.2.0");
  expect(await run("switch")).toBe(0);
  expect((await readState(places.state))?.version).toBe("0.2.0");
  expect(view).not.toHaveBeenCalled();
});

test.each([
  [true, true, 0, "paired", "Running and paired."],
  [true, true, 0, "pairing", "Running, waiting to be paired."],
  [true, true, 20, "connecting", "Starting, or waiting for the internet."],
  [false, false, 20, "pairing", "Stopped by you. Start it with: mueue start"],
  [false, true, 20, "pairing", "Stopped. Update it with: mueue update"],
  [false, true, 21, "paired", "Stopped. Another copy of this player has taken over."],
  [false, true, 22, "paired", "Stopped. Install Brave, then: mueue start"],
  [false, true, 23, "paired", "Stopped. Install xvfb, then: mueue start"],
  [false, true, 1, "paired", "Starting again after a problem."],
] as const)(
  "status for running %s, enabled %s, exit %i and %s says %s",
  async (isRunning, isEnabled, exitStatus, type, line) => {
    const { owner, lines, places, service, inputs } = await commandHome();
    Object.assign(service.viewState, {
      isRunning,
      isEnabled,
      exitStatus,
      isFailed: !isRunning && isEnabled,
      isInstalled: true,
    });
    await writeState(places.state, {
      version: inputs.version,
      isReady: type !== "connecting",
      cloud: type === "pairing" ? { type, code: "ABC23467" } : { type },
    });
    expect(await owner()).toBe(0);
    expect(lines).toEqual([
      "Mueue player 0.1.0",
      line,
      ...(isRunning && type === "pairing"
        ? ["Pairing code: ABC23467. Enter it at https://room.example"]
        : []),
      "Sound output: same as the computer",
      "Log: journalctl --user -u mueue -n 50",
    ]);
  },
);

test("status does not show a stale pairing code from another version", async () => {
  const { owner, lines, places, service } = await commandHome();
  service.viewState.isRunning = true;
  await writeState(places.state, {
    version: version("0.0.1"),
    isReady: true,
    cloud: { type: "pairing", code: "ABC23467" },
  });
  expect(await owner()).toBe(0);
  expect(lines[1]).toBe("Starting, or waiting for the internet.");
  expect(lines.join(" ")).not.toContain("ABC23467");
});

test("a missing output is said so", async () => {
  const { owner, lines, places, run } = await commandHome();
  await run("install");
  await writeSettings(places.folder, { output: "alsa.room", turnedOnLingering: false });
  expect(await owner()).toBe(0);
  expect(lines).toContain(
    "Sound output: alsa.room, which is not there now. Sound goes to the computer's own choice.",
  );
});

test("sound saves the lasting name and restarts only a running player", async () => {
  const { owner, run, inputs, lines, places, service, ask } = await commandHome();
  await run("install");
  inputs.pwDump = async () => ({
    code: 0,
    stdout: JSON.stringify([
      {
        type: "PipeWire:Interface:Node",
        info: {
          props: {
            "media.class": "Audio/Sink",
            "node.name": "alsa.room",
            "node.description": "Office",
          },
        },
      },
    ]),
  });
  const restart = vi.spyOn(service, "restart");
  ask.mockResolvedValueOnce("2");
  expect(await owner("sound")).toBe(0);
  expect(lines).toEqual(["1. Same as the computer", "2. Office"]);
  expect(await readSettings(places.folder)).toEqual({
    output: "alsa.room",
    turnedOnLingering: true,
  });
  await owner();
  expect(lines).toContain("Sound output: Office");
  for (const answer of [null, "", "-1", "1.0", "3", "1x"]) {
    ask.mockResolvedValueOnce(answer);
    await owner("sound");
    expect((await readSettings(places.folder)).output).toBe("alsa.room");
  }
  await owner("stop");
  ask.mockResolvedValueOnce("1");
  expect(await owner("sound")).toBe(0);
  expect((await readSettings(places.folder)).output).toBeNull();
  expect(restart).toHaveBeenCalledTimes(1);
});

test("run saves every state with its own version and resets failures once after a continuous ready minute", async () => {
  const { run, places, inputs, controller, clock, systemctl } = await commandHome();
  await mkdir(places.folder, { recursive: true });
  await writeSettings(places.folder, { output: "room", turnedOnLingering: false });
  const started = vi.fn<typeof inputs.startPlayer>();
  const stop = vi.fn(async () => {});
  inputs.startPlayer = started.mockResolvedValue({ stop });
  const running = run("run");
  await until(() => started.mock.calls.length > 0);
  const options = started.mock.calls[0]?.[0];
  if (!options) throw new Error("Player did not start");
  const { output, onState, home } = options;
  expect(home).toBe(inputs.home);
  expect(output).toBe("room");
  onState({ isReady: true, cloud: { type: "pairing", code: "ABC23467" } });
  await until(
    () => existsSync(places.state) && readFileSync(places.state, "utf8").includes("ABC23467"),
  );
  expect(clock.nextIn).toBe(60_000);
  clock.advance(59_999);
  onState({ isReady: false, cloud: { type: "connecting" } });
  await until(() => readFileSync(places.state, "utf8").includes("connecting"));
  expect((await readState(places.state))?.isReady).toBe(false);
  clock.advance(60_000);
  expect(systemctl).not.toHaveBeenCalled();
  onState({ isReady: true, cloud: { type: "pairing", code: "XYZ23467" } });
  clock.advance(30_000);
  onState({ isReady: true, cloud: { type: "paired" } });
  clock.advance(30_000);
  expect(systemctl.mock.calls).toEqual([[["--user", "reset-failed", "mueue"]]]);
  onState({ isReady: false, cloud: { type: "connecting" } });
  onState({ isReady: true, cloud: { type: "paired" } });
  clock.advance(60_000);
  controller.abort();
  expect(await running).toBe(0);
  expect(stop).toHaveBeenCalledOnce();
  expect(systemctl).toHaveBeenCalledOnce();
  expect(await readState(places.state)).toEqual({
    version: "0.1.0",
    isReady: true,
    cloud: { type: "paired" },
  });
});

test.each([
  ["inactive", 0, "Stopped by you. Start it with: mueue start"],
  ["inactive", 1, "Stopped by you. Start it with: mueue start"],
  ["activating", 0, "Starting again after a problem."],
  ["failed", 0, "Starting again after a problem."],
  ["failed", 20, "Stopped. Update it with: mueue update"],
] as const)(
  "status for an enabled %s player with exit %i says %s",
  async (state, exitStatus, line) => {
    const { owner, lines, service } = await commandHome();
    Object.assign(service.viewState, {
      isInstalled: true,
      isEnabled: true,
      exitStatus,
      isActivating: state === "activating",
      isFailed: state === "failed",
    });
    expect(await owner()).toBe(0);
    expect(lines[1]).toBe(line);
  },
);

test("status shows just the saved name when outputs could not be checked", async () => {
  const { run, owner, places, inputs, lines } = await commandHome();
  expect(await run("install")).toBe(0);
  await writeSettings(places.folder, { output: "alsa.room", turnedOnLingering: false });
  inputs.pwDump = async () => ({ code: 1, stdout: "" });
  expect(await owner()).toBe(0);
  expect(lines).toContain("Sound output: alsa.room");
});
