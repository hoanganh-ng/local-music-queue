import { createHash } from "node:crypto";
import { type FileHandle, mkdir, open, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { parseVersion, type Version } from "../version.ts";
import type { RunProgram } from "../yt-dlp.ts";
import { checksumFor } from "../yt-dlp-install.ts";

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const ARCHIVE_LIMIT = 200_000_000;
const SUMS_LIMIT = 64 * 1024;

async function request(fetch: typeof globalThis.fetch, address: string, ms: number) {
  let url = new URL(address);
  const signal = AbortSignal.timeout(ms);
  for (let hops = 0; hops <= 5; hops++) {
    if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) {
      throw new Error("Unsafe release address.");
    }
    const response = await fetch(url.href, { redirect: "manual", signal });
    if (response.ok) return { response, url };
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (!REDIRECTS.has(response.status) || !location) throw new Error("Release unavailable.");
    url = new URL(location, url);
  }
  throw new Error("Too many redirects.");
}

export async function newestVersion(
  fetch: typeof globalThis.fetch,
  base: string,
): Promise<Version> {
  const { response, url } = await request(fetch, `${base}/latest`, 15_000);
  await response.body?.cancel();
  const tag = /\/tag\/player-v([^/]+)$/.exec(url.pathname)?.[1];
  const version = parseVersion(tag ?? "");
  if (!version) throw new Error("Invalid release tag.");
  return version;
}

async function* bytes(response: Response, limit: number) {
  const body = response.body;
  if (!body) throw new Error("Empty download.");
  if (Number(response.headers.get("content-length")) > limit) {
    await body.cancel();
    throw new Error("Download too large.");
  }
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error("Download too large.");
    yield chunk;
  }
}

async function checksum(fetch: typeof globalThis.fetch, folder: string, name: string) {
  const { response } = await request(fetch, `${folder}/SHA256SUMS`, 15_000);
  const chunks: Uint8Array[] = [];
  for await (const chunk of bytes(response, SUMS_LIMIT)) chunks.push(chunk);
  const expected = checksumFor(Buffer.concat(chunks).toString("utf8"), name);
  if (!expected) throw new Error("No matching checksum.");
  return expected;
}

async function saveArchive(fetch: typeof globalThis.fetch, url: string, file: FileHandle) {
  const { response } = await request(fetch, url, 180_000);
  const hash = createHash("sha256");
  async function* checked() {
    for await (const chunk of bytes(response, ARCHIVE_LIMIT)) {
      hash.update(chunk);
      yield chunk;
    }
  }
  await pipeline(checked(), file.createWriteStream());
  return hash.digest("hex");
}

export function releases(arch: string, tar: RunProgram) {
  async function download(
    fetch: typeof globalThis.fetch,
    base: string,
    version: Version,
    into: string,
  ): Promise<void> {
    if (arch !== "x64" && arch !== "arm64") throw new Error("Unsupported processor.");
    const name = `player-linux-${arch}.tar.gz`;
    const folder = `${base}/download/player-v${version}`;
    const file = join(dirname(into), name);
    const expected = await checksum(fetch, folder, name);
    const archive = await open(file, "wx", 0o600);
    try {
      const actual = await saveArchive(fetch, `${folder}/${name}`, archive);
      if (actual !== expected) throw new Error("The release checksum did not match.");
      await mkdir(into, { mode: 0o700 });
      const result = await tar(["--no-same-owner", "-xzf", file, "-C", into], 120_000);
      if (result.code !== 0) throw new Error("Could not unpack the release.");
      const held = await readFile(join(into, "version"), "utf8");
      if (held.replace(/\n+$/, "") !== version)
        throw new Error(`The release does not hold version ${version}.`);
    } finally {
      await archive.close();
      await rm(file, { force: true });
    }
  }
  return { download };
}
