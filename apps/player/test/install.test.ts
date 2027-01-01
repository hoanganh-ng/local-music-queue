import { existsSync, promises as fs } from "node:fs";
import {
  chmod,
  link,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { expect, test, vi } from "vitest";
import { loadSecret } from "../src/identity.ts";
import { versionAt } from "../src/installed/versions.ts";
import { readSettings } from "../src/settings.ts";
import { writeState } from "../src/state-file.ts";
import { commandHome, version } from "./command-home.ts";

test("a first installation ends with the pairing code", async () => {
  const { run, places, service, loginctl, lines, inputs, source } = await commandHome();
  const reload = vi.spyOn(service, "reload");
  const start = vi.spyOn(service, "turnOn");
  start.mockImplementationOnce(async () => {
    Object.assign(service.viewState, { isInstalled: true, isEnabled: true, isRunning: true });
    await writeState(places.state, {
      version: inputs.version,
      isReady: true,
      cloud: { type: "pairing", code: "ABC23467" },
    });
  });
  expect(await run("install")).toBe(0);
  expect((await stat(places.folder)).mode & 0o777).toBe(0o700);
  expect(await versionAt(places.current)).toBe("0.1.0");
  expect(await readFile(join(places.current, "program.js"), "utf8")).toBe("program.js");
  expect(await readFile(places.command, "utf8")).toBe(
    await readFile(join(source, "mueue"), "utf8"),
  );
  expect((await stat(places.command)).mode & 0o100).toBeTruthy();
  for (const name of ["mueue.service", "mueue-switch.service"])
    expect(await readFile(join(places.units, name), "utf8")).toBe(
      await readFile(join(source, name), "utf8"),
    );
  expect(loginctl.mock.calls.map(([args]) => args)).toEqual([
    ["show-user", "owner", "--property=Linger", "--value"],
    ["--no-ask-password", "enable-linger"],
  ]);
  expect((await readSettings(places.folder)).turnedOnLingering).toBe(true);
  expect(reload).toHaveBeenCalledBefore(start);
  expect(lines).toEqual([
    "Mueue player 0.1.0",
    "Running, waiting to be paired.",
    "Pairing code: ABC23467. Enter it at https://room.example",
    "Sound output: same as the computer",
    "Log: journalctl --user -u mueue -n 50",
  ]);
});

test("over an existing pairing the secret stays and no code is shown", async () => {
  const { run, places, lines } = await commandHome();
  const before = await loadSecret(places.folder);
  expect(await run("install")).toBe(0);
  expect((await loadSecret(places.folder)) === before).toBe(true);
  expect(lines.includes("Running and paired.")).toBe(true);
  expect(lines.some((line) => line.includes("Pairing code") || line.includes(before))).toBe(false);
});

test.each(["snap", "package", "waiting"])(
  "a player started by hand is left alone and nothing is changed",
  async (kind) => {
    const { run, home, proc, places, lines, service, loginctl } = await commandHome();
    const pid = join(proc, "42");
    await mkdir(pid);
    await writeFile(join(pid, "environ"), `LANG=C\0HOME=${home}\0`);
    if (kind === "waiting")
      await writeFile(join(pid, "cmdline"), "node\0/work/apps/player/src/main.ts\0--flag\0");
    else {
      const profile = kind === "snap" ? places.snapProfile : join(places.folder, "browser");
      await mkdir(profile, { recursive: true });
      await symlink("machine-42", join(profile, "SingletonLock"));
      await writeFile(join(pid, "cmdline"), `brave\0--user-data-dir=${profile}\0`);
    }
    const before = await readdir(home, { recursive: true });
    expect(await run("install")).toBe(1);
    expect(lines).toEqual([
      "A player started by hand is running. End it, then paste the line again. Nothing was changed.",
    ]);
    expect(await readdir(home, { recursive: true })).toEqual(before);
    expect(loginctl).not.toHaveBeenCalled();
    expect(service.viewState.isInstalled).toBe(false);
  },
);

test("another home, development profiles and an argument with a different ending are ignored", async () => {
  const { run, home, proc, places } = await commandHome();
  const profile = `${places.snapProfile}-dev`;
  await mkdir(profile, { recursive: true });
  await symlink("machine-3", join(profile, "SingletonLock"));
  for (const [pid, path, arg] of [
    ["1", `${home}-other`, "apps/player/src/main.ts"],
    ["2", home, "apps/player/src/main.tsx"],
    ["3", home, `--user-data-dir=${profile}`],
    ["4", home, "apps/player/src/development.ts"],
  ] as const) {
    await mkdir(join(proc, pid));
    await writeFile(join(proc, pid, "cmdline"), `node\0${arg}\0`);
    await writeFile(join(proc, pid, "environ"), `OTHER_HOME=${home}\0HOME=${path}\0`);
  }
  expect(await run("install")).toBe(0);
});

test("installing the same version again changes nothing", async () => {
  const { run, service, places, loginctl, lines, inputs, request } = await commandHome();
  const turnOn = vi.spyOn(service, "turnOn");
  const restart = vi.spyOn(service, "restart");
  expect(await run("install")).toBe(0);
  const before = await readdir(places.folder, { recursive: true });
  loginctl.mockClear();
  for (const v of ["0.1.0", "0.0.9"]) {
    inputs.version = version(v);
    expect(await run("install")).toBe(0);
    expect(lines).toContain("Mueue player 0.1.0");
  }
  expect(await readdir(places.folder, { recursive: true })).toEqual(before);
  expect(turnOn).toHaveBeenCalledTimes(1);
  expect(restart).not.toHaveBeenCalled();
  expect(loginctl).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

test("installing a chosen newer version uses that one, whatever the newest release is", async () => {
  const { run, service, places, source, inputs, lines, request } = await commandHome();
  expect(await run("install")).toBe(0);
  inputs.version = version("0.3.0");
  await writeFile(join(source, "version"), "0.3.0");
  service.ready.add("0.3.0");
  expect(await run("install")).toBe(0);
  expect(request).not.toHaveBeenCalled();
  expect(await versionAt(places.current)).toBe("0.3.0");
  expect(lines).toContain("Updated to 0.3.0.");
  expect(lines).toContain("Mueue player 0.3.0");
});

test("the installer waits five minutes and shows what to do when lingering is refused or the command is outside PATH", async () => {
  const { run, places, inputs, loginctl, clock, service, lines } = await commandHome();
  inputs.path = `/other:${inputs.path}-extra`;
  loginctl
    .mockResolvedValueOnce({ code: 0, stdout: "no" })
    .mockResolvedValueOnce({ code: 1, stdout: "" });
  service.ready.clear();
  expect(await run("install")).toBe(1);
  expect(clock.now()).toBe(300_000);
  expect(lines).toContain(
    "To start before anyone signs in, run: sudo loginctl enable-linger owner",
  );
  expect(lines).toContain(`Type it in full: '${places.command}'`);
  expect(lines).toContain("Starting, or waiting for the internet.");
  expect((await readSettings(places.folder)).turnedOnLingering).toBe(false);
});

test("a first install does not overwrite a linked command or unit", async () => {
  const { root, run, places, service } = await commandHome();
  const outside = join(root, "other");
  await writeFile(outside, "keep");
  await mkdir(join(places.command, ".."), { recursive: true });
  await mkdir(places.units, { recursive: true });
  await symlink(outside, places.command);
  await symlink(outside, join(places.units, "mueue.service"));
  expect(await run("install")).toBe(1);
  expect(await readFile(outside, "utf8")).toBe("keep");
  expect(service.viewState.isInstalled).toBe(false);
});

test.each(["mueue", "mueue.service", "mueue-switch.service"])(
  "a first installation refuses an unrelated %s before changing anything",
  async (file) => {
    const { home, run, places, service, lines, loginctl } = await commandHome();
    const path = file === "mueue" ? places.command : join(places.units, file);
    await mkdir(dirname(path), { recursive: true });
    const original = `${"keep\n".repeat(20)}# mueue: copied to\nDescription=Mueue player\n`;
    await writeFile(path, original);
    const before = await readdir(home, { recursive: true });
    expect(await run("install")).toBe(1);
    expect(lines).toEqual([
      `${path} is already there and is not from this player. Nothing was changed.`,
    ]);
    expect(await readdir(home, { recursive: true })).toEqual(before);
    expect(await readFile(path, "utf8")).toBe(original);
    expect(loginctl).not.toHaveBeenCalled();
    expect(service.viewState.isRunning).toBe(false);
  },
);

test("replacing our command and units keeps the other names of hard links unchanged", async () => {
  const { run, places, source, root } = await commandHome();
  const files = new Map([
    [places.command, "# mueue: copied to another place"],
    [join(places.units, "mueue.service"), "Description=Mueue player"],
    [join(places.units, "mueue-switch.service"), "Description=Mueue player, finishing an update"],
  ]);
  for (const [path, marker] of files) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, marker);
    await link(path, join(root, basename(path)));
  }
  expect(await run("install")).toBe(0);
  for (const [path, marker] of files) {
    expect(await readFile(join(root, basename(path)), "utf8")).toBe(marker);
    expect(await readFile(path, "utf8")).toBe(await readFile(join(source, basename(path)), "utf8"));
  }
});

test.each([
  ["safe-Home_1.2", "ROOT/safe-Home_1.2/.local/bin/mueue"],
  ["owner's $room", "'ROOT/owner'\\''s $room/.local/bin/mueue'"],
  ["a+b", "'ROOT/a+b/.local/bin/mueue'"],
])("the full command for %s is safe to paste", async (name, expected) => {
  const { run, inputs, root, lines } = await commandHome(name);
  inputs.path = "";
  expect(await run("install")).toBe(0);
  expect(lines).toContain(`Type it in full: ${expected.replace("ROOT", root)}`);
});

vi.mock(import("node:fs/promises"), async (original) => {
  const files = await original();
  return {
    ...files,
    chmod: vi.fn(files.chmod),
    rename: vi.fn(files.rename),
    writeFile: vi.fn(files.writeFile),
  };
});

test.each([
  "marker",
  "parent list",
  "permissions",
  "version",
  "current",
  "command",
  "player unit",
  "switch unit",
  "lingering",
  "reload",
  "enable",
  "start",
])("install finishes after a cut at %s", async (step) => {
  const { run, owner, places, service, source, loginctl, lines } = await commandHome();
  const marker = join(places.folder, "installing");
  const player = join(places.units, "mueue.service");
  const switching = join(places.units, "mueue-switch.service");
  const steps = new Map([
    [join(places.versions, "0.1.0"), "version"],
    [places.current, "current"],
    [places.command, "command"],
    [player, "player unit"],
    [switching, "switch unit"],
  ]);
  function cut() {
    service.viewState.isInstalled = existsSync(player);
    throw new Error("cut");
  }
  vi.mocked(writeFile).mockImplementation(async (path, data, options) => {
    await fs.writeFile(path, data, options);
    if (step === "marker" && path === marker) cut();
    if (step === "parent list" && path === join(places.folder, "created-parents")) cut();
  });
  if (step === "permissions")
    vi.mocked(chmod).mockImplementationOnce(async (path, mode) => {
      await fs.chmod(path, mode);
      cut();
    });
  vi.mocked(rename).mockImplementation(async (from, to) => {
    await fs.rename(from, to);
    if (steps.get(String(to)) === step) cut();
  });
  const reload = vi.spyOn(service, "reload");
  if (step === "lingering") reload.mockImplementationOnce(async () => cut());
  const start = service.turnOn;
  if (["reload", "enable", "start"].includes(step)) {
    vi.spyOn(service, "turnOn").mockImplementationOnce(async () => {
      if (step === "enable") service.viewState.isEnabled = true;
      if (step === "start") await start();
      cut();
    });
  }
  try {
    expect(await run("install")).toBe(1);
    expect(existsSync(marker)).toBe(true);
  } finally {
    vi.mocked(writeFile).mockReset();
    vi.mocked(chmod).mockReset();
    vi.mocked(rename).mockReset();
  }
  reload.mockClear();
  expect(await run("install")).toBe(0);
  expect(existsSync(marker)).toBe(false);
  expect(await versionAt(places.current)).toBe("0.1.0");
  for (const file of [places.command, player, switching])
    expect(await readFile(file, "utf8")).toBe(await readFile(join(source, basename(file)), "utf8"));
  expect(loginctl).toHaveBeenCalledWith(["--no-ask-password", "enable-linger"]);
  expect(reload).toHaveBeenCalledOnce();
  expect(service.viewState.isRunning).toBe(true);
  expect(await owner("stop")).toBe(0);
  expect(await run("install")).toBe(1);
  expect(lines).toEqual(["The player is stopped. Start it first: mueue start"]);
});

test("a cut while waiting for readiness leaves installation complete", async () => {
  const { inputs, run, places, service, owner, lines } = await commandHome();
  service.ready.clear();
  inputs.sleep = async () => {
    throw new Error("cut");
  };
  expect(await run("install")).toBe(1);
  expect(service.viewState.isRunning).toBe(true);
  expect(existsSync(join(places.folder, "installing"))).toBe(false);
  expect(await owner("stop")).toBe(0);
  expect(await run("install")).toBe(1);
  expect(lines).toEqual(["The player is stopped. Start it first: mueue start"]);
});

test("an unrelated loaded unit is named even if systemd sees it as installed", async () => {
  const { run, service, places, lines } = await commandHome();
  const path = join(places.units, "mueue.service");
  await mkdir(places.units, { recursive: true });
  await writeFile(path, "Description=Something else");
  service.viewState.isInstalled = true;
  expect(await run("install")).toBe(1);
  expect(lines).toEqual([
    `${path} is already there and is not from this player. Nothing was changed.`,
  ]);
});

test("an owner stop after interrupted startup still prevents installation", async () => {
  const { run, owner, service, lines } = await commandHome();
  vi.spyOn(service, "turnOn").mockImplementationOnce(async () => {
    Object.assign(service.viewState, { isInstalled: true, isEnabled: true });
    throw new Error("cut");
  });
  expect(await run("install")).toBe(1);
  expect(await owner("stop")).toBe(0);
  expect(await run("install")).toBe(1);
  expect(lines).toEqual(["The player is stopped. Start it first: mueue start"]);
});

test("an owner stop cannot remove an installation marker through a linked player folder", async () => {
  const { owner, places, root } = await commandHome();
  const other = join(root, "other");
  await mkdir(other);
  await mkdir(dirname(places.folder), { recursive: true });
  await symlink(other, places.folder);
  await writeFile(join(other, "installing"), "keep");
  await owner("stop");
  expect(await readFile(join(other, "installing"), "utf8")).toBe("keep");
});
