import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import player from "../package.json" with { type: "json" };
import { parseVersion } from "../src/version.ts";
import { hashOf, matchesChecksum } from "../src/yt-dlp-install.ts";

const here = import.meta.dirname;
const source = join(here, "../src");
const node = "v24.24.0";
const commands = ["mueue", "mueue.service", "mueue-switch.service"];
const page = ["sound-page.html", "sound-page.js", "sound-page-rules.js"];
const files = ["node", "node-LICENSE", "program.js", ...page, "version", ...commands];

type Options = {
  fetch: typeof globalThis.fetch;
  folder: string;
  processors: readonly ("x64" | "arm64")[];
  version?: string;
};

async function download(fetch: Options["fetch"], name: string) {
  const response = await fetch(`https://nodejs.org/dist/${node}/${name}`, {
    redirect: "error",
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`Could not download ${name}.`);
  return Buffer.from(await response.arrayBuffer());
}

async function addNode(
  fetch: Options["fetch"],
  cache: string,
  cwd: string,
  sums: string,
  arch: string,
) {
  const prefix = `node-${node}-linux-${arch}`;
  const name = `${prefix}.tar.gz`;
  const archive = join(cache, name);
  const saved = await readFile(archive).catch(() => null);
  if (!saved || !matchesChecksum(saved, sums, name)) {
    const body = await download(fetch, name);
    if (!matchesChecksum(body, sums, name)) throw new Error("Node.js checksum did not match.");
    const part = join(cwd, name);
    await writeFile(part, body);
    await rename(part, archive);
  }
  execFileSync(
    "tar",
    ["--no-same-owner", "-xzf", archive, `${prefix}/bin/node`, `${prefix}/LICENSE`],
    { cwd },
  );
  await rename(join(cwd, prefix, "bin/node"), join(cwd, "node"));
  await rename(join(cwd, prefix, "LICENSE"), join(cwd, "node-LICENSE"));
}

async function pack(cwd: string, arch: string) {
  for (const file of files) {
    await chmod(join(cwd, file), file === "node" || file === "mueue" ? 0o755 : 0o644);
  }
  const name = `player-linux-${arch}.tar.gz`;
  execFileSync("tar", ["--owner=0", "--group=0", "--numeric-owner", "-czf", name, ...files], {
    cwd,
  });
  const hash = hashOf(await readFile(join(cwd, name)));
  return { name, line: `${hash}  ${name}\n` };
}

export async function buildRelease({
  fetch,
  folder,
  processors,
  version = player.version,
}: Options) {
  if (!parseVersion(version)) throw new Error("Invalid player version.");
  const cache = resolve(folder, "cache");
  await mkdir(cache, { recursive: true });
  const cwd = await mkdtemp(resolve(folder, ".build-"));
  try {
    await build({
      entryPoints: [join(source, "installed/program.ts")],
      outfile: join(cwd, "program.js"),
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node24",
    });
    for (const file of commands) await copyFile(join(here, file), join(cwd, file));
    for (const file of page) await copyFile(join(source, file), join(cwd, file));
    await writeFile(join(cwd, "version"), `${version}\n`);
    const sums = (await download(fetch, "SHASUMS256.txt")).toString("utf8");
    const archives = [];
    for (const arch of processors) {
      await addNode(fetch, cache, cwd, sums, arch);
      archives.push(await pack(cwd, arch));
    }
    await writeFile(join(cwd, "SHA256SUMS"), archives.map(({ line }) => line).join(""));
    for (const file of [...archives.map(({ name }) => name), "SHA256SUMS"]) {
      await rename(join(cwd, file), join(folder, file));
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [, , version = player.version, folder = join(here, "../dist")] = process.argv;
  await buildRelease({ fetch, folder, processors: ["x64", "arm64"], version });
}
