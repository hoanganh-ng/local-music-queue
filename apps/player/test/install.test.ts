import { mkdir, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { loadSecret } from "../src/identity.ts";
import { versionAt } from "../src/installed/versions.ts";
import { readSettings } from "../src/settings.ts";
import { writeState } from "../src/state-file.ts";
import { commandHome, version } from "./command-home.ts";

test("a first installation ends with the pairing code", async () => {
  const { run, places, service, loginctl, lines, inputs } = await commandHome();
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
  expect(await readFile(places.command, "utf8")).toBe("mueue");
  expect((await stat(places.command)).mode & 0o100).toBeTruthy();
  for (const name of ["mueue.service", "mueue-switch.service"])
    expect(await readFile(join(places.units, name), "utf8")).toBe(name);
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
  expect(lines).toContain(`Type it in full: ${places.command}`);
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
