import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import player from "../package.json" with { type: "json" };
import { STOP_CODES } from "../src/stop-reasons.ts";
import { build, checksum, type Machine, machine, nodeSite } from "./release-home.ts";
import { until } from "./stand-in-server.ts";

const release = resolve(import.meta.dirname, "../release");
const commands = ["mueue", "mueue.service", "mueue-switch.service"];
const page = ["sound-page.html", "sound-page.js", "sound-page-rules.js"];
const files = [...commands, ...page, "program.js", "version", "node", "node-LICENSE"];

async function unpack({ root, env, folder }: Machine, arch = "x64") {
  const cwd = join(root, arch);
  await mkdir(cwd);
  const archive = join(folder, `player-linux-${arch}.tar.gz`);
  execFileSync("tar", ["--same-permissions", "-xzf", archive], { cwd, env });
  return cwd;
}

test("the archive holds exactly the ten files", async () => {
  const m = await machine();
  await build(m, ["x64", "arm64"], "1.2.3");
  const sums = await readFile(join(m.folder, "SHA256SUMS"), "utf8");
  expect(sums.trim().split("\n")).toHaveLength(2);
  for (const arch of ["x64", "arm64"]) {
    const name = `player-linux-${arch}.tar.gz`;
    const archive = join(m.folder, name);
    expect(sums).toContain(`${checksum(await readFile(archive))}  ${name}\n`);
    const cwd = await unpack(m, arch);
    const listing = execFileSync("tar", ["--numeric-owner", "-tvzf", archive], {
      cwd,
      env: m.env,
      encoding: "utf8",
    })
      .trim()
      .split("\n");
    expect(listing).toHaveLength(10);
    for (const line of listing) expect(line).toMatch(/^-[-rwx]+ +0\/0 /);
    expect((await readdir(cwd)).sort()).toEqual([...files].sort());
    for (const file of files) {
      const mode = (await stat(join(cwd, file))).mode & 0o777;
      expect(mode).toBe(["node", "mueue"].includes(file) ? 0o755 : 0o644);
    }
    for (const file of [...commands, ...page]) {
      const from = page.includes(file) ? join(release, "../src") : release;
      expect(await readFile(join(cwd, file))).toEqual(await readFile(join(from, file)));
    }
    expect(await readFile(join(cwd, "version"), "utf8")).toBe("1.2.3\n");
    expect(await readFile(join(cwd, "node-LICENSE"), "utf8")).toBe(arch);
    expect(await readFile(join(cwd, "node"))).toEqual(
      await readFile(join(m.root, `node-v24.24.0-linux-${arch}/bin/node`)),
    );
  }
});

test("the packaged service restarts on failure except for exactly the permanent stop codes", async () => {
  const m = await machine();
  await build(m);
  const cwd = await unpack(m);
  const unit = await readFile(join(cwd, "mueue.service"), "utf8");
  const service = unit.split("[Service]")[1]?.split("\n[")[0] ?? "";
  expect(service.match(/^Restart=.*$/gm)).toEqual(["Restart=on-failure"]);
  const prevent = [...service.matchAll(/^RestartPreventExitStatus=(.*)$/gm)];
  expect(prevent).toHaveLength(1);
  const codes = prevent[0]?.[1]?.trim().split(/\s+/).map(Number) ?? [];
  expect(codes).not.toContain(1);
  expect(codes.sort()).toEqual(Object.values(STOP_CODES).sort());
});

test("the build checks Node.js before unpacking and reuses a checked download", async () => {
  const m = await machine();
  const { fetch, requests } = await nodeSite(m);
  const { buildRelease } = await import("../release/build-release.ts");
  const options = { fetch, folder: m.folder, processors: ["x64"] as const };
  await buildRelease(options);
  const cwd = await unpack(m);
  expect(await readFile(join(cwd, "version"), "utf8")).toBe(`${player.version}\n`);
  await buildRelease(options);
  expect(requests.filter((name) => name.endsWith(".tar.gz"))).toEqual([
    "node-v24.24.0-linux-x64.tar.gz",
  ]);
  expect(existsSync(join(m.folder, "player-linux-arm64.tar.gz"))).toBe(false);
  await expect(buildRelease({ ...options, version: "../bad" })).rejects.toThrow(/version/i);
});

test("a wrong Node.js checksum stops the build", async () => {
  const m = await machine();
  const { fetch } = await nodeSite(m, true);
  const { buildRelease } = await import("../release/build-release.ts");
  await expect(buildRelease({ fetch, folder: m.folder, processors: ["arm64"] })).rejects.toThrow(
    /checksum/i,
  );
  expect(existsSync(join(m.folder, "player-linux-arm64.tar.gz"))).toBe(false);
});

test("the program in it starts without the project folder", async () => {
  const m = await machine();
  await build(m);
  const cwd = await unpack(m);
  await m.standIn("brave-browser", 'echo started > "$HOME/browser"');
  const result = spawnSync(join(cwd, "node"), [join(cwd, "program.js"), "unknown"], {
    cwd: m.root,
    env: m.env,
    encoding: "utf8",
  });
  expect(result.status).toBe(2);
  expect(result.stdout).toContain("mueue status");
  expect(await readdir(m.env.HOME)).toEqual([]);
});

test("run starts the player and ends with 0 on SIGTERM", { timeout: 30_000 }, async () => {
  const m = await machine();
  await build(m);
  const cwd = await unpack(m);
  await mkdir(m.places.folder, { recursive: true });
  await mkdir(join(m.env.XDG_RUNTIME_DIR, "mueue"));
  const binary = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
  await writeFile(join(m.places.folder, binary), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  await m.standIn("systemctl", "exit 1");
  await m.standIn(
    "Xvfb",
    `echo 7 >&3
exec node -e 'process.stdin.resume()' <&3`,
  );
  const browser = join(m.env.PATH, "brave-browser");
  await writeFile(
    browser,
    `#!/usr/bin/env node
import {writeFileSync} from "node:fs";
const base = process.argv.at(-1);
if (new URL(base).hostname !== "localhost") process.exit(1);
writeFileSync(process.argv[2].slice("--user-data-dir=".length) + "/Local State", "{}");
for(const file of ["","sound-page.js","sound-page-rules.js"]) {
  const res = await fetch(base+file);
  if (!res.ok || !(await res.text())) process.exit(1);
}
const response = await fetch(base+"events");
writeFileSync(process.env.HOME + "/opened", "");
let calls = "";
for await (const data of response.body) {
  calls += Buffer.from(data);
  if (calls.includes('"call":"close"')) {
    writeFileSync(process.env.HOME + "/closed", "");
    break;
  }
}
`,
    { mode: 0o755 },
  );
  const child = spawn(join(cwd, "node"), [join(cwd, "program.js"), "run"], {
    env: { ...m.env, MUSIC_QUEUE_BROWSER: browser, MUSIC_QUEUE_ADDRESS: "http://127.0.0.1:1" },
    cwd: m.root,
    stdio: "ignore",
  });
  const ended = once(child, "close");
  try {
    await until(
      () =>
        (existsSync(join(m.env.HOME, "opened")) && existsSync(m.places.state)) ||
        child.exitCode !== null,
      10_000,
    );
    expect(existsSync(join(m.env.HOME, "opened"))).toBe(true);
    expect(existsSync(m.places.state)).toBe(true);
  } finally {
    child.kill("SIGTERM");
    await ended;
  }
  expect(child.exitCode).toBe(0);
  expect(existsSync(join(m.env.HOME, "closed"))).toBe(true);
});

async function publisher() {
  const m = await machine();
  const sha = "a".repeat(40);
  const tag = `player-v${player.version}`;
  await m.standIn(
    "git",
    `case "$*" in
  "status --porcelain") if [ "$FAULT" = dirty ]; then echo "?? other"; fi ;;
  "rev-parse HEAD") echo ${sha} ;;
  "fetch --no-tags origin dev") ;;
  "merge-base --is-ancestor ${sha} origin/dev")
    if [ "$FAULT" = error ]; then echo simulated-private-detail >&2; exit 128; fi
    [ "$FAULT" != branch ] ;;
  "tag --list $TAG") if [ "$FAULT" = local ]; then echo "$TAG"; fi ;;
  "ls-remote --tags origin refs/tags/$TAG")
    if [ "$FAULT" = remote ]; then echo "${sha} refs/tags/$TAG"; fi ;;
  *) exit 5 ;;
esac`,
  );
  await m.standIn("gh", 'printf "%s\\n" "$@" > "$HOME/gh"');
  const publish = (fault: string) =>
    spawnSync(process.execPath, [join(release, "publish-release.ts")], {
      cwd: m.root,
      env: { ...m.env, FAULT: fault, TAG: tag, GH_REPO: "someone/fork" },
      encoding: "utf8",
    });
  const log = join(m.env.HOME, "gh");
  return { publish, log, sha, tag, standIn: m.standIn };
}

test.each(["git", "gh"])("publishing keeps %s diagnostics private", async (tool) => {
  const { publish, standIn } = await publisher();
  await standIn(tool, "echo simulated-private-detail >&2; exit 1");
  const result = publish("");
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe("Could not publish the player. Check git and gh.\n");
});

test("publishing refuses uncommitted changes, a commit that is not on dev and a version that exists", async () => {
  const { publish, log, sha, tag } = await publisher();
  for (const [fault, why] of [
    ["dirty", "uncommitted"],
    ["branch", "origin/dev"],
    ["error", "Could not publish the player. Check git and gh."],
    ["local", "exists"],
    ["remote", "exists"],
  ] as const) {
    const result = publish(fault);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(why);
    expect(existsSync(log)).toBe(false);
  }
  const result = publish("");
  expect(result.status).toBe(0);
  expect(result.stdout.trim().split("\n")).toEqual([
    `MUSIC_QUEUE_VERSION=${player.version} bash apps/web/public/install.sh`,
    `gh release edit ${tag} --prerelease=false --latest --repo hoanganh-ng/local-music-queue`,
  ]);
  const args = (await readFile(log, "utf8")).trim().split("\n");
  expect(args).toEqual([
    "release",
    "create",
    tag,
    "--repo",
    "hoanganh-ng/local-music-queue",
    "--prerelease",
    "--target",
    sha,
    "--notes",
    expect.stringMatching(/arm64.*untested/i),
    ...["player-linux-x64.tar.gz", "player-linux-arm64.tar.gz", "SHA256SUMS"].map((name) =>
      resolve(release, "../dist", name),
    ),
  ]);
});
