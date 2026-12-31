import { createHash } from "node:crypto";
import { chmod, mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const RELEASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/";

export async function installYtDlp(
  folder: string,
  fetch: typeof globalThis.fetch,
): Promise<string> {
  const name = binaryName();
  const path = join(folder, name);
  if (await isFile(path)) return path;
  await mkdir(folder, { recursive: true });
  const sums = await downloadText(fetch, `${RELEASE}SHA2-256SUMS`, "SHA2-256SUMS");
  const body = await downloadBytes(fetch, `${RELEASE}${name}`, name);
  const temporary = `${path}.${process.pid}.part`;
  try {
    await writeFile(temporary, body);
    const expected = checksumFor(sums, name);
    const actual = createHash("sha256").update(body).digest("hex");
    if (expected === null || actual !== expected) {
      throw new Error("The yt-dlp download did not match its published checksum.");
    }
    await chmod(temporary, 0o755);
    await rename(temporary, path);
    return path;
  } catch (error) {
    await remove(temporary);
    throw error;
  }
}

function binaryName(): string {
  if (process.platform !== "linux") {
    throw new Error("This player needs Linux.");
  }
  if (process.arch === "x64") return "yt-dlp_linux";
  if (process.arch === "arm64") return "yt-dlp_linux_aarch64";
  throw new Error("This player needs an x64 or arm64 processor.");
}

async function downloadText(
  fetch: typeof globalThis.fetch,
  url: string,
  label: string,
): Promise<string> {
  return new TextDecoder().decode(await downloadBytes(fetch, url, label));
}

async function downloadBytes(
  fetch: typeof globalThis.fetch,
  url: string,
  label: string,
): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(`Could not download ${label}.`);
  }
  if (!response.ok) {
    throw new Error(`Could not download ${label} (${response.status}).`);
  }
  try {
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new Error(`Could not download ${label}.`);
  }
}

function checksumFor(sums: string, name: string): string | null {
  for (const line of sums.split("\n")) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(\S+)$/.exec(line.trim());
    if (match?.[2] === name) return match[1]?.toLowerCase() ?? null;
  }
  return null;
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

async function remove(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
