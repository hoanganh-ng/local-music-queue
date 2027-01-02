import { chmod, rename, writeFile } from "node:fs/promises";

export async function writePrivateFile(path: string, body: string): Promise<void> {
  const unfinished = `${path}.${process.pid}.part`;
  await writeFile(unfinished, body, { mode: 0o600 });
  await chmod(unfinished, 0o600);
  await rename(unfinished, path);
}
