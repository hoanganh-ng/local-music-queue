import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { build, type Machine, machine } from "./release-home.ts";
import { until } from "./stand-in-server.ts";

const installer = resolve(import.meta.dirname, "../../web/public/install.sh");

test("bash accepts the script", async () => {
  const { root, env } = await machine();
  expect(spawnSync("/bin/bash", ["-n", installer], { env, cwd: root }).status).toBe(0);
});

async function prerequisites() {
  const m = await machine();
  await m.tools("flock", "sha256sum", "mkdir", "mktemp", "rm");
  await m.standIn("id", `echo "\${OWNER:-1000}"`);
  await m.standIn(
    "uname",
    `case "$1" in
    -s) echo "\${OS:-Linux}" ;;
    -m) echo "\${CPU:-x86_64}" ;;
    *) exit 1 ;;
  esac`,
  );
  await m.standIn("loginctl", "echo yes");
  await m.standIn(
    "systemctl",
    `case "$*" in
    "--user show-environment") [ -z "\${NO_SERVICE:-}" ] ;;
    "--user show mueue "*)
      if [ -f "$XDG_RUNTIME_DIR/mueue/state.json" ]; then
        printf '%s\\n' LoadState=loaded ActiveState=active UnitFileState=enabled ExecMainStatus=0
      else
        echo LoadState=not-found
      fi ;;
    "--user show mueue-switch "*) echo LoadState=not-found ;;
    "--user daemon-reload"|"--user enable mueue mueue-switch") ;;
    "--user start mueue")
      mkdir "$XDG_RUNTIME_DIR/mueue"
      echo '{"isReady":true,"version":"0.1.0","cloud":{"type":"pairing","code":"ABC23467"}}' > "$XDG_RUNTIME_DIR/mueue/state.json" ;;
    *) exit 1 ;;
  esac`,
  );
  for (const program of ["brave-browser", "Xvfb"]) await m.standIn(program, "exit 1");
  // Only the fixture's own requests may reach curl.
  await m.standIn(
    "curl",
    `printf '%s\\n' "$*" >> "$XDG_RUNTIME_DIR/requests"
  for arg do
    case "$arg" in
      -L|--location) exit 1 ;;
      "$LOCAL"/*) ;;
      *://*) exit 1 ;;
    esac
  done
  [ -n "$LOCAL" ] || exit 1
  exec /usr/bin/curl "$@"`,
  );
  return m;
}

function run(m: Machine, args: string[], extra: Record<string, string> = {}, input = "") {
  const child = spawn("/bin/bash", args, { cwd: m.root, env: { ...m.env, LOCAL: "", ...extra } });
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      output += chunk;
    });
  child.stdin.on("error", () => {});
  child.stdin.end(input);
  return once(child, "close").then(([code]) => ({ code, output }));
}

async function withoutSnap(m: Machine) {
  const copy = join(m.root, "install.sh");
  const script = await readFile(installer, "utf8");
  expect(script.match(/^readonly .*\/snap\/bin\/brave.*$/gm)).toHaveLength(1);
  await writeFile(copy, script.replace("/snap/bin/brave", join(m.root, "absent")));
  return copy;
}

test.each([
  ["root", "as yourself", { OWNER: "0" }],
  ["Linux", "Linux", { OS: "Darwin" }],
  ["processor", "64-bit", { CPU: "i686" }],
  ["systemd", "systemd", { NO_SERVICE: "yes" }],
  ["curl", "curl", {}],
  ["tar", "tar", {}],
  ["gzip", "gzip", {}],
  ["sha256sum", "sha256sum", {}],
  ["flock", "flock", {}],
  ["brave-browser", "sudo snap install brave", {}],
  ["Xvfb", "sudo apt install xvfb", {}],
] as const)(
  "each missing requirement is named and nothing is changed",
  async (name, message, env) => {
    const m = await prerequisites();
    await m.tools("tar", "gzip");
    if (!Object.keys(env).length) await rm(join(m.env.PATH, name));
    const { code, output } = await run(m, [await withoutSnap(m)], env);
    expect(code).toBe(1);
    expect(output).toContain(message);
    expect(await readdir(m.env.HOME)).toEqual([]);
    expect(await readdir(m.env.XDG_RUNTIME_DIR)).toEqual([]);
    expect(await readdir(m.env.TMPDIR)).toEqual([]);
  },
);

test("everything missing is listed at once", async () => {
  const m = await machine();
  await m.tools("id", "uname");
  const { code, output } = await run(m, [], {}, await readFile(installer, "utf8"));
  expect(code).toBe(1);
  for (const need of [
    "systemd",
    "curl",
    "tar",
    "gzip",
    "sha256sum",
    "flock",
    "sudo apt install xvfb",
    "sudo apt install coreutils",
    "sudo apt install util-linux",
  ])
    expect(output).toContain(need);
  // The unmodified script may still find the host's snap.
  const all = await run(m, [await withoutSnap(m)]);
  expect(all.output).toContain("sudo snap install brave");
  expect(all.output).toContain("sudo apt install xvfb");
  expect(await readdir(m.env.HOME)).toEqual([]);
  expect(await readdir(m.env.XDG_RUNTIME_DIR)).toEqual([]);
});

test("other distributions get package names without Ubuntu commands", async () => {
  const m = await machine();
  await m.tools("id", "uname");
  const copy = await withoutSnap(m);
  const distro = join(m.root, "os-release");
  await writeFile(distro, "ID=fedora\n");
  const script = (await readFile(copy, "utf8")).replace("/etc/os-release", distro);
  const { code, output } = await run(m, [], {}, script);
  expect(code).toBe(1);
  expect(output).not.toContain("sudo");
  for (const name of ["brave-browser", "xvfb", "coreutils", "util-linux"])
    expect(output).toContain(name);
});

test("a script that arrives cut off does nothing", async () => {
  const m = await prerequisites();
  await m.tools("tar", "gzip");
  await m.standIn("id", 'echo called > "$HOME/checked"; echo 1000');
  const text = await readFile(installer, "utf8");
  for (let part = 1; part < 10; part++) {
    await run(m, [], {}, text.slice(0, Math.floor((text.length * part) / 10)));
    expect(await readdir(m.env.HOME)).toEqual([]);
    expect(await readdir(m.env.TMPDIR)).toEqual([]);
    expect(await readdir(m.env.XDG_RUNTIME_DIR)).toEqual([]);
  }
});

async function served(fault = "") {
  const m = await prerequisites();
  const arm = fault === "arm";
  await build(m, arm ? ["arm64"] : ["x64"], "0.1.0");
  const download = fault === "version" ? "/download/player-v0.1.1" : "/download/player-v0.1.0";
  const name = arm ? "player-linux-arm64.tar.gz" : "player-linux-x64.tar.gz";
  const archive = await readFile(join(m.folder, name));
  const sums = await readFile(join(m.folder, "SHA256SUMS"), "utf8");
  const requests: string[] = [];
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const server = createServer((req, res) => {
    const path = req.url ?? "";
    requests.push(path);
    if (path === "/latest") {
      if (fault === "page") return res.end("/tag/player-v0.1.0");
      const location =
        fault === "unsafe" ? "http://127.0.0.1.invalid/tag/player-v0.1.0" : "/tag/player-v0.1.0";
      return res.writeHead(302, { location }).end("player-v9.9.9");
    }
    if (path === `${download}/SHA256SUMS`)
      return res.end(fault === "wrong" ? `${"0".repeat(64)}  ${name}\n` : sums);
    if (path === `${download}/${name}`) return res.writeHead(302, { location: "/asset" }).end();
    if (path !== "/asset" || fault === "missing") return res.writeHead(404).end();
    if (fault === "hold") {
      void gate.then(() => res.end(archive));
      return;
    }
    res.end(archive);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(async () => {
    release();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  const base = `http://127.0.0.1:${address.port}`;
  const env = { LOCAL: base, MUSIC_QUEUE_RELEASES: base, CPU: arm ? "aarch64" : "x86_64" };
  const install = (extra: Record<string, string> = {}) => run(m, [installer], { ...env, ...extra });
  return { ...m, requests, release, install, serverEnv: env };
}

test("the pasted line installs and shows the pairing code", { timeout: 20000 }, async () => {
  const m = await served();
  const { code, output } = await run(m, [], m.serverEnv, await readFile(installer, "utf8"));
  expect(code, output).toBe(0);
  expect(output).toContain(
    "Pairing code: ABC23467. Enter it at https://music-queue.somestuffs.workers.dev",
  );
  expect(m.requests).toContain("/latest");
  expect(m.requests).toContain("/asset");
  expect(await readdir(m.env.TMPDIR)).toEqual([]);
  expect(await readdir(m.places.current)).toHaveLength(10);
});

test("it works in a home folder with a space", async () => {
  const m = await served("arm");
  // A matching folder on the owner’s CDPATH must not replace the checked download.
  await mkdir(join(m.root, "player"));
  const { code, output } = await m.install({ MUSIC_QUEUE_VERSION: "0.1.0", CDPATH: m.root });
  expect(code, output).toBe(0);
  expect(output).toContain(`Type it in full: '${m.env.HOME}/.local/bin/mueue'`);
  expect(m.requests).not.toContain("/latest");
  expect(m.requests).toContain("/download/player-v0.1.0/player-linux-arm64.tar.gz");
});

test("a checked archive with the wrong version is refused before running Node.js", async () => {
  const m = await served("version");
  const { code, output } = await m.install({ MUSIC_QUEUE_VERSION: "0.1.1" });
  expect(code).toBe(1);
  expect(output.trimEnd()).toMatch(/The release does not hold version 0\.1\.1\.$/);
  expect(existsSync(join(m.env.XDG_RUNTIME_DIR, "node-ran"))).toBe(false);
  expect(await readdir(m.env.HOME)).toEqual([]);
  expect(await readdir(m.env.TMPDIR)).toEqual([]);
});

test("the command works from any folder", async () => {
  const m = await served();
  expect((await m.install()).code).toBe(0);
  const result = spawnSync(m.places.command, [], {
    cwd: m.env.TMPDIR,
    env: m.env,
    encoding: "utf8",
  });
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("Mueue player 0.1.0");
  expect(result.stdout).toContain("Pairing code: ABC23467");
});

test.each([
  { fault: "wrong", rule: "a wrong checksum changes nothing", message: "checksum" },
  { fault: "node", rule: "a Node.js that does not run here is said so", message: "Node.js" },
  { fault: "missing", rule: "a failed download leaves no files", message: "404" },
  { fault: "page", rule: "the latest page cannot supply a version", message: "release" },
  { fault: "unsafe", rule: "a tag on an unsafe redirect is refused", message: "release" },
])("$rule", async ({ fault, message }) => {
  const m = await served(fault);
  const { code, output } = await m.install(fault === "node" ? { BROKEN_NODE: "yes" } : {});
  expect(code).not.toBe(0);
  expect(output).toContain(message);
  expect(await readdir(m.env.HOME)).toEqual([]);
  expect(await readdir(m.env.TMPDIR)).toEqual([]);
  if (fault === "page" || fault === "unsafe") expect(m.requests).toEqual(["/latest"]);
});

test("a second installation or mueue update at the same time says an update is running", {
  timeout: 30000,
}, async () => {
  const m = await served("hold");
  let ended = false;
  const first = m.install().finally(() => {
    ended = true;
  });
  try {
    await until(() => ended || m.requests.includes("/asset"), 10000);
    expect(ended).toBe(false);
    const second = await m.install();
    expect(second.code).toBe(1);
    expect(second.output).toContain("An update is running. Try again in a minute.");
    const update = spawnSync(resolve(import.meta.dirname, "../release/mueue"), ["update"], {
      cwd: m.root,
      env: m.env,
      encoding: "utf8",
    });
    expect(update.status).toBe(1);
    expect(update.stdout).toContain("An update is running. Try again in a minute.");
  } finally {
    m.release();
    await first;
  }
  expect((await first).code).toBe(0);
});

test("versions and the release address are checked before downloading", async () => {
  const m = await prerequisites();
  await m.tools("tar", "gzip");
  for (const version of ["../bad", "1.2", "1.2.33333", "1.2.3-beta", "1.2.3\n"]) {
    const { code, output } = await run(m, [installer], { MUSIC_QUEUE_VERSION: version });
    expect(code).toBe(1);
    expect(output).toMatch(/version/i);
  }
  for (const base of [
    "file:///tmp",
    "http://localhost",
    "http://127.0.0.1.example",
    "http://127.0.0.1:80@other",
  ]) {
    expect((await run(m, [installer], { MUSIC_QUEUE_RELEASES: base })).code).toBe(1);
  }
  expect(existsSync(join(m.env.XDG_RUNTIME_DIR, "requests"))).toBe(false);
  expect(await readdir(m.env.HOME)).toEqual([]);
});

test("the default release site uses only HTTPS and the redirect URL", async () => {
  const m = await prerequisites();
  await m.tools("tar", "gzip");
  const { code } = await run(m, [installer]);
  expect(code).not.toBe(0);
  const flags = await readFile(join(m.env.XDG_RUNTIME_DIR, "requests"), "utf8");
  for (const flag of [
    "--proto =https",
    "--proto-redir =https",
    "--connect-timeout",
    "--speed-limit 1000",
    "--speed-time 30",
    "%{redirect_url}",
    "https://github.com/hoanganh-ng/local-music-queue/releases/latest",
  ])
    expect(flags).toContain(flag);
});
