import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const SECRET_FILE = "secret";
const SECRET_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export async function loadSecret(folder: string): Promise<string> {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await chmod(folder, 0o700);
  const path = join(folder, SECRET_FILE);
  try {
    const saved = (await readFile(path, "utf8")).trim();
    // The cloud refuses any other shape, so a damaged one could never connect again.
    if (SECRET_SHAPE.test(saved)) return saved;
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  const secret = randomBytes(32).toString("base64url");
  const unfinished = `${path}.${process.pid}`;
  await writeFile(unfinished, secret, { mode: 0o600 });
  await rename(unfinished, path);
  return secret;
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
