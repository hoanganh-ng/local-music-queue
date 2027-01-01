import { createHash } from "node:crypto";
import { chmod, mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fetchWithRedirects } from "./fetch-with-redirects.ts";

const RELEASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/";
const SUMS_MS = 10_000;
const PROGRAM_MS = 120_000;

export async function installYtDlp(
  folder: string,
  fetch: typeof globalThis.fetch,
): Promise<string> {
  const name = binaryName();
  const path = join(folder, name);
  if (await isFile(path)) return path;
  await mkdir(folder, { recursive: true });
  const body = await downloadChecked(fetch, name);
  const temporary = beside(path);
  try {
    await putCopy(temporary, body);
    await rename(temporary, path);
    return path;
  } catch (error) {
    await removeCopy(temporary);
    throw error;
  }
}

export async function downloadSums(fetch: typeof globalThis.fetch): Promise<string> {
  return downloadText(fetch, `${RELEASE}SHA2-256SUMS`, "SHA2-256SUMS", SUMS_MS);
}

export async function downloadBinary(
  fetch: typeof globalThis.fetch,
  name: string,
): Promise<Uint8Array> {
  return downloadBytes(fetch, `${RELEASE}${name}`, name, PROGRAM_MS);
}

export async function downloadChecked(
  fetch: typeof globalThis.fetch,
  name: string,
): Promise<Uint8Array> {
  const sums = await downloadSums(fetch);
  const body = await downloadBinary(fetch, name);
  if (!matchesChecksum(body, sums, name)) {
    throw new Error("The yt-dlp download did not match its published checksum.");
  }
  return body;
}

export function matchesChecksum(body: Uint8Array, sums: string, name: string): boolean {
  const expected = checksumFor(sums, name);
  return expected !== null && hashOf(body) === expected;
}

export function hashOf(body: Uint8Array): string {
  return createHash("sha256").update(body).digest("hex");
}

export function beside(path: string): string {
  // One name, so the next download replaces a leftover from a stop.
  return `${path}.part`;
}

export async function putCopy(path: string, body: Uint8Array): Promise<void> {
  await writeFile(path, body);
  await chmod(path, 0o755);
}

export async function removeCopy(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch {
    // A leftover that cannot be removed must not hide the renewal or the retry.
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
  limitMs: number,
): Promise<string> {
  return new TextDecoder().decode(await downloadBytes(fetch, url, label, limitMs));
}

async function downloadBytes(
  fetch: typeof globalThis.fetch,
  url: string,
  label: string,
  limitMs: number,
): Promise<Uint8Array> {
  let response: Response;
  try {
    // A hung GitHub must not hold the player, or a renewal, open.
    response = (await fetchWithRedirects(fetch, url, limitMs)).response;
  } catch {
    throw new Error(`Could not download ${label}.`);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Could not download ${label} (${response.status}).`);
  }
  try {
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new Error(`Could not download ${label}.`);
  }
}

export function checksumFor(sums: string, name: string): string | null {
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

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
