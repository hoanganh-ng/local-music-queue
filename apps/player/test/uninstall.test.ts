import { mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { commandHome } from "./command-home.ts";

test("uninstalling leaves nothing in the home folder", async () => {
  const { run, owner, home, places, loginctl, lines, ask, service } = await commandHome();
  const before = await readdir(home, { recursive: true });
  await run("install");
  await mkdir(places.snapProfile, { recursive: true });
  await mkdir(join(places.folder, "browser"), { recursive: true });
  await writeFile(join(places.folder, "secret"), "");
  const remove = vi.spyOn(service, "remove");
  const reload = vi.spyOn(service, "reload");
  ask.mockResolvedValue("yes");
  expect(await owner("uninstall")).toBe(0);
  expect(ask).toHaveBeenCalledWith(
    "This removes the player from this computer. To free your account too, first press Unpair on the Home page. Type yes to go on:",
  );
  expect(remove).toHaveBeenCalledBefore(reload);
  expect(loginctl).toHaveBeenCalledWith(["--no-ask-password", "disable-linger"]);
  expect(await readdir(home, { recursive: true })).toEqual(before);
  expect(lines).toEqual([
    "Removed. If you did not press Unpair, your account still shows this speaker as offline until you do.",
  ]);
});

test("anything but yes changes nothing", async () => {
  const { run, owner, home, ask, service, loginctl } = await commandHome();
  expect(await run("install")).toBe(0);
  const before = await readdir(home, { recursive: true });
  loginctl.mockClear();
  for (const answer of [null, "", "no", "YES", "y", "yes "]) {
    ask.mockResolvedValueOnce(answer);
    await owner("uninstall");
    expect(service.viewState.isRunning).toBe(true);
    expect(await readdir(home, { recursive: true })).toEqual(before);
    expect(loginctl).not.toHaveBeenCalled();
  }
});

test("uninstall leaves existing lingering, unrelated files and the targets of links alone", async () => {
  const { run, owner, home, root, places, loginctl, ask } = await commandHome();
  loginctl.mockResolvedValueOnce({ code: 0, stdout: "yes\n" });
  expect(await run("install")).toBe(0);
  await writeFile(join(places.units, "other.service"), "keep");
  const outside = join(root, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "keep"), "keep");
  await symlink(outside, join(places.folder, "browser"));
  await mkdir(join(home, "snap/brave/common"), { recursive: true });
  await symlink(outside, places.snapProfile);
  await rm(places.command);
  await symlink(outside, places.command);
  ask.mockResolvedValue("yes");
  expect(await owner("uninstall")).toBe(0);
  expect(loginctl.mock.calls.some(([args]) => args.includes("disable-linger"))).toBe(false);
  expect(await readFile(join(outside, "keep"), "utf8")).toBe("keep");
  expect(await readdir(places.units)).toEqual(["other.service"]);
  expect(await readdir(home, { recursive: true })).not.toContain(".local/bin/mueue");
});

test.each([".config", ".local", "snap/brave"])(
  "uninstall never descends through a linked parent %s",
  async (parent) => {
    const { owner, home, root, ask } = await commandHome();
    const outside = join(root, "outside");
    const link = join(home, parent);
    await mkdir(join(link, ".."), { recursive: true });
    await mkdir(outside);
    await symlink(outside, link);
    for (const file of [
      "systemd/user/mueue.service",
      "share/local-music-queue/keep",
      "bin/mueue",
      "common/local-music-queue/keep",
    ]) {
      await mkdir(join(outside, file, ".."), { recursive: true });
      await writeFile(join(outside, file), "keep");
    }
    const before = await readdir(outside, { recursive: true });
    ask.mockResolvedValue("yes");
    await owner("uninstall");
    expect(await readdir(outside, { recursive: true })).toEqual(before);
  },
);

test("uninstall ignores settings linked outside the player folder and keeps pre-existing empty parents", async () => {
  const { home, root, run, owner, ask, loginctl, places } = await commandHome();
  await mkdir(join(home, ".local/bin"), { recursive: true });
  await mkdir(join(home, ".config/systemd"), { recursive: true });
  const before = (await readdir(home, { recursive: true })).sort();
  expect(await run("install")).toBe(0);
  const outside = join(root, "settings");
  await writeFile(outside, JSON.stringify({ output: null, turnedOnLingering: true }));
  await rm(join(places.folder, "settings.json"));
  await symlink(outside, join(places.folder, "settings.json"));
  loginctl.mockClear();
  ask.mockResolvedValue("yes");
  expect(await owner("uninstall")).toBe(0);
  expect(loginctl).not.toHaveBeenCalled();
  expect((await readdir(home, { recursive: true })).sort()).toEqual(before);
});

test("uninstall checks the parents again after waiting for the service to stop", async () => {
  const { home, root, run, owner, ask, service } = await commandHome();
  expect(await run("install")).toBe(0);
  const outside = join(root, "outside");
  const keep = join(outside, "common/local-music-queue/keep");
  await mkdir(join(keep, ".."), { recursive: true });
  await writeFile(keep, "keep");
  await mkdir(join(home, "snap"));
  service.remove = () => symlink(outside, join(home, "snap/brave"));
  ask.mockResolvedValue("yes");
  expect(await owner("uninstall")).toBe(1);
  expect(await readFile(keep, "utf8")).toBe("keep");
});

test("a refusal to undo lingering is reported and the command still comes off last", async () => {
  const { home, run, owner, ask, loginctl, lines } = await commandHome();
  expect(await run("install")).toBe(0);
  const remaining: string[][] = [];
  loginctl.mockImplementationOnce(async () => {
    remaining.push(await readdir(home, { recursive: true }));
    return { code: 1, stdout: "" };
  });
  ask.mockResolvedValue("yes");
  expect(await owner("uninstall")).toBe(1);
  expect(remaining[0]).toContain(".local/bin/mueue");
  expect(remaining[0]).not.toContain(".local/share/local-music-queue");
  expect(lines).toContain("Could not turn off lingering. Run: sudo loginctl disable-linger owner");
  expect(await readdir(home)).toEqual([]);
});
