import { expect, test } from "vitest";
import { systemdService } from "../src/installed/service.ts";
import type { RunProgram } from "../src/yt-dlp.ts";

function recording(answers: Record<string, { code: number; stdout: string }>): {
  run: RunProgram;
  calls: string[][];
} {
  const calls: string[][] = [];
  const run: RunProgram = async (args) => {
    calls.push([...args]);
    const key = args.join(" ");
    return answers[key] ?? { code: 0, stdout: "" };
  };
  return { run, calls };
}

const mueueShow = "--user show mueue --property=LoadState,ActiveState,UnitFileState,ExecMainStatus";
const switchShow = "--user show mueue-switch --property=LoadState,ActiveState";

const player = "LoadState=loaded\nActiveState=active\nUnitFileState=enabled\nExecMainStatus=0\n";
const switching = "LoadState=loaded\nActiveState=inactive\n";

test("view asks each unit once for exactly the fields it reads", async () => {
  const { run, calls } = recording({
    [mueueShow]: { code: 0, stdout: player },
    [switchShow]: { code: 0, stdout: switching },
  });
  const view = await systemdService(run).view();
  expect(calls).toEqual([
    ["--user", "show", "mueue", "--property=LoadState,ActiveState,UnitFileState,ExecMainStatus"],
    ["--user", "show", "mueue-switch", "--property=LoadState,ActiveState"],
  ]);
  expect(view).toEqual({
    isInstalled: true,
    isEnabled: true,
    isRunning: true,
    exitStatus: 0,
    isSwitching: false,
    isActivating: false,
    isFailed: false,
  });
});

test("view never fails for a unit that does not exist", async () => {
  const { run } = recording({
    [mueueShow]: {
      code: 0,
      stdout: "LoadState=not-found\nActiveState=inactive\nUnitFileState=\nExecMainStatus=0\n",
    },
    [switchShow]: { code: 0, stdout: "LoadState=not-found\nActiveState=inactive\n" },
  });
  await expect(systemdService(run).view()).resolves.toEqual({
    isInstalled: false,
    isEnabled: false,
    isRunning: false,
    exitStatus: 0,
    isSwitching: false,
    isActivating: false,
    isFailed: false,
  });
});

test("a missing systemctl cannot give a view", async () => {
  await expect(systemdService(async () => ({ code: 1, stdout: "" })).view()).rejects.toThrow();
});

test.each([
  [mueueShow, 1, player],
  [switchShow, 1, switching],
  [mueueShow, 0, "LoadState=loaded\nActiveState=active\n"],
  [mueueShow, 0, player.replace("Status=0", "Status=bad")],
  [switchShow, 0, "LoadState=loaded\n"],
] as const)("a failed or incomplete query for %s throws", async (query, code, stdout) => {
  const { run } = recording({
    [mueueShow]: { code: 0, stdout: player },
    [switchShow]: { code: 0, stdout: switching },
    [query]: { code, stdout },
  });
  await expect(systemdService(run).view()).rejects.toThrow();
});

test("mueue-switch is switching while it is active or activating", async () => {
  for (const state of ["active", "activating"]) {
    const { run } = recording({
      [mueueShow]: {
        code: 0,
        stdout:
          "LoadState=loaded\nActiveState=inactive\nUnitFileState=enabled\nExecMainStatus=20\n",
      },
      [switchShow]: { code: 0, stdout: `LoadState=loaded\nActiveState=${state}\n` },
    });
    const view = await systemdService(run).view();
    expect(view.isSwitching).toBe(true);
    expect(view.isRunning).toBe(false);
    expect(view.exitStatus).toBe(20);
    expect(view.isEnabled).toBe(true);
  }
});

test("turnOn enables both units and starts mueue", async () => {
  const { run, calls } = recording({});
  await systemdService(run).turnOn();
  expect(calls).toEqual([
    ["--user", "enable", "mueue", "mueue-switch"],
    ["--user", "start", "mueue"],
  ]);
});

test("turnOff disables and stops mueue alone", async () => {
  const { run, calls } = recording({});
  await systemdService(run).turnOff();
  expect(calls).toEqual([["--user", "disable", "--now", "mueue"]]);
});

test("restart and turnOn throw when systemctl fails", async () => {
  const run: RunProgram = async () => ({ code: 1, stdout: "" });
  await expect(systemdService(run).restart()).rejects.toThrow();
  await expect(systemdService(run).turnOn()).rejects.toThrow();
});

test("runSwitch starts mueue-switch", async () => {
  const { run, calls } = recording({});
  await systemdService(run).runSwitch();
  expect(calls).toEqual([["--user", "start", "mueue-switch"]]);
});

test("reload, restart, restartIfRunning and remove use the user manager", async () => {
  const { run, calls } = recording({
    [mueueShow]: { code: 0, stdout: player },
    [switchShow]: { code: 0, stdout: switching },
  });
  const service = systemdService(run);
  await service.reload();
  await service.restart();
  await service.restartIfRunning();
  await service.remove();
  expect(calls).toEqual([
    ["--user", "daemon-reload"],
    ["--user", "restart", "mueue"],
    ["--user", "show", "mueue", "--property=LoadState,ActiveState,UnitFileState,ExecMainStatus"],
    ["--user", "show", "mueue-switch", "--property=LoadState,ActiveState"],
    ["--user", "restart", "mueue"],
    ["--user", "disable", "--now", "mueue", "mueue-switch"],
  ]);
});

test("a stopped installation stays stopped when the sound changes", async () => {
  const { run, calls } = recording({
    [switchShow]: { code: 0, stdout: switching },
    [mueueShow]: {
      code: 0,
      stdout: "ExecMainStatus=0\nUnitFileState=disabled\nActiveState=inactive\nLoadState=loaded\n",
    },
  });
  const service = systemdService(run);
  expect(await service.view()).toEqual({
    isInstalled: true,
    isRunning: false,
    isEnabled: false,
    isSwitching: false,
    isActivating: false,
    isFailed: false,
    exitStatus: 0,
  });
  await service.restartIfRunning();
  expect(calls.some((args) => args.includes("restart"))).toBe(false);
});

test("a failed start after enabling and a failed switch are reported", async () => {
  const { run } = recording({
    "--user start mueue": { code: 1, stdout: "" },
    "--user start mueue-switch": { code: 1, stdout: "" },
  });
  await expect(systemdService(run).turnOn()).rejects.toThrow();
  await expect(systemdService(run).runSwitch()).rejects.toThrow();
});

test("starts and stops allow a slow shutdown and the switch gets five minutes", async () => {
  const limits: (number | undefined)[] = [];
  const service = systemdService(async (args, limitMs) => {
    if (args.includes("start") || args.includes("restart") || args.includes("--now"))
      limits.push(limitMs);
    return { code: 0, stdout: "" };
  });
  await service.turnOn();
  await service.restart();
  await service.turnOff();
  await service.remove();
  await service.runSwitch();
  expect(limits.pop()).toBe(300_000);
  expect(limits).toHaveLength(4);
  for (const ms of limits) expect(ms).toBeGreaterThan(30_000);
});

test.each(["inactive", "activating", "failed"])(
  "view distinguishes a player that is %s",
  async (state) => {
    const { run } = recording({
      [mueueShow]: {
        code: 0,
        stdout: player.replace("ActiveState=active", `ActiveState=${state}`),
      },
      [switchShow]: { code: 0, stdout: switching },
    });
    expect(await systemdService(run).view()).toMatchObject({
      isRunning: false,
      isActivating: state === "activating",
      isFailed: state === "failed",
    });
  },
);
