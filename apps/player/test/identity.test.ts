import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadSecret } from "../src/identity.ts";

test("creates a 43-character secret readable only by its user", async () => {
  const folder = join(await mkdtemp(join(tmpdir(), "lmq-")), "player");
  const secret = await loadSecret(folder);
  expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(await readFile(join(folder, "secret"), "utf8")).toBe(secret);
  expect((await stat(folder)).mode & 0o777).toBe(0o700);
  expect((await stat(join(folder, "secret"))).mode & 0o777).toBe(0o600);
});

test("returns the same secret on a later run", async () => {
  const folder = join(await mkdtemp(join(tmpdir(), "lmq-")), "player");
  const first = await loadSecret(folder);
  expect(await loadSecret(folder)).toBe(first);
});

test("a damaged secret is replaced", async () => {
  const folder = await mkdtemp(join(tmpdir(), "lmq-"));
  await writeFile(join(folder, "secret"), "");
  const secret = await loadSecret(folder);
  expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(await loadSecret(folder)).toBe(secret);
});
