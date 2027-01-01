import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished, vi } from "vitest";
import player from "../package.json" with { type: "json" };
import { placesIn } from "../src/installed/places.ts";

export async function machine() {
  const root = await mkdtemp(join(tmpdir(), "lmq-release-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const env = {
    HOME: join(root, "a home"),
    XDG_RUNTIME_DIR: join(root, "run"),
    TMPDIR: join(root, "temp files"),
    PATH: join(root, "bin"),
  };
  for (const [name, folder] of Object.entries(env)) {
    await mkdir(folder);
    vi.stubEnv(name, folder);
  }
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const places = placesIn(env.HOME, env.XDG_RUNTIME_DIR);
  const folder = join(root, "release files");
  async function tools(...names: string[]) {
    for (const name of names) await symlink(join("/usr/bin", name), join(env.PATH, name));
  }
  async function standIn(name: string, body: string) {
    await writeFile(join(env.PATH, name), `#!/bin/sh\nset -eu\n${body}\n`, { mode: 0o755 });
  }
  return { root, env, places, folder, tools, standIn };
}

export type Machine = Awaited<ReturnType<typeof machine>>;

export function checksum(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function nodeSite({ root, env, tools }: Machine, broken = false) {
  await tools("tar", "gzip");
  await symlink(process.execPath, join(env.PATH, "node"));
  // The installer looks for hand-started players. Give it an empty process list.
  await writeFile(
    join(root, "offline.mjs"),
    `
    import fs from "node:fs/promises";
    import { syncBuiltinESMExports } from "node:module";
    const list = fs.readdir;
    fs.readdir = (path,...args) => path === "/proc" ? Promise.resolve([]) : list(path,...args);
    syncBuiltinESMExports();
    globalThis.fetch = globalThis.WebSocket = function () { process.exit(90); };
  `,
  );
  const files = new Map<string, Buffer>();
  let sums = "";
  for (const arch of ["x64", "arm64"]) {
    const name = `node-v24.24.0-linux-${arch}`;
    await mkdir(join(root, name, "bin"), { recursive: true });
    await writeFile(join(root, name, "LICENSE"), arch);
    await writeFile(
      join(root, name, "bin/node"),
      `#!/bin/sh
# ${arch}
echo called > "$XDG_RUNTIME_DIR/node-ran"
[ "\${1:-}" != "--version" ] || [ -z "\${BROKEN_NODE:-}" ] || exit 1
if [ "\${2:-}" = install ]; then
  [ /dev/stdin -ef /dev/null ] || exit 91
fi
exec node --import "$XDG_RUNTIME_DIR/../offline.mjs" "$@"
`,
    );
    const archive = `${name}.tar.gz`;
    execFileSync("tar", ["-czf", archive, name], { cwd: root, env });
    const bytes = await readFile(join(root, archive));
    files.set(archive, bytes);
    sums += `${broken ? "0".repeat(64) : checksum(bytes)}  ${archive}\n`;
  }
  files.set("SHASUMS256.txt", Buffer.from(sums));
  const requests: string[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = String(input);
    const base = "https://nodejs.org/dist/v24.24.0/";
    if (!url.startsWith(base)) throw new Error("Unexpected request");
    const file = url.slice(base.length);
    requests.push(file);
    const bytes = files.get(file);
    if (!bytes) throw new Error("Missing fixture");
    return new Response(new Uint8Array(bytes));
  };
  return { fetch, requests };
}

export async function build(
  machine: Machine,
  processors: ("x64" | "arm64")[] = ["x64"],
  version = player.version,
) {
  const { fetch, requests } = await nodeSite(machine);
  const { buildRelease } = await import("../release/build-release.ts");
  await buildRelease({ fetch, folder: machine.folder, processors, version });
  return requests;
}
