import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { versionAt } from "../src/installed/versions.ts";
import { commandHome } from "./command-home.ts";

const archive = "player-linux-x64.tar.gz";
const body = "A stand-in archive";
const digest = createHash("sha256").update(body).digest("hex");

async function installed(fault = "") {
  const fixture = await commandHome();
  const { run, service, inputs, places } = fixture;
  expect(await run("install")).toBe(0);
  service.ready.add("0.2.0");
  const latest = fault === "older" ? "0.0.9" : "0.2.0";
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const path = req.url ?? "";
    requests.push(path);
    if (path === "/latest") return res.writeHead(302, { Location: `/tag/player-v${latest}` }).end();
    if (path === `/tag/player-v${latest}`) return res.end("player-v9.9.9");
    if (path === "/download/player-v0.2.0/SHA256SUMS") return res.end(`${digest}  ${archive}\n`);
    if (path === `/download/player-v0.2.0/${archive}`)
      return res.writeHead(307, { Location: "/asset" }).end();
    if (path !== "/asset") return res.writeHead(404).end();
    if (fault === "cut") {
      res.writeHead(200, { "Content-Length": body.length });
      res.write("part", () => res.destroy());
      return;
    }
    res.end(fault === "damaged" ? "damage" : body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  inputs.base = `http://127.0.0.1:${address.port}`;
  inputs.fetch = async (input, init) => {
    if (new URL(String(input)).origin !== inputs.base)
      throw new Error("Outside local release server");
    return fetch(input, init);
  };
  const tar = vi.fn(async (args: readonly string[]) => {
    const at = args.indexOf("-C");
    const into = args[at + 1];
    const file = args[args.indexOf("-xzf") + 1];
    if (!file || !into || at < 0) throw new Error("Missing folder or archive");
    const empty = await readdir(into);
    if (
      empty.length !== 0 ||
      !args.includes("--no-same-owner") ||
      (await readFile(file, "utf8")) !== body
    )
      throw new Error("Unsafe tar");
    await writeFile(join(into, "version"), fault === "version" ? "0.1.1" : "0.2.0");
    await writeFile(join(into, "program.js"), "new", { mode: fault === "copy" ? 0 : 0o600 });
    return { code: fault === "tar" ? 1 : 0, stdout: "" };
  });
  inputs.tar = tar;
  const before = await readdir(places.folder, { recursive: true });
  const restart = vi.spyOn(service, "restart");
  async function unchanged() {
    expect(await fixture.owner("update")).toBe(1);
    expect(await readdir(places.folder, { recursive: true })).toEqual(before);
    expect(await versionAt(places.current)).toBe("0.1.0");
    expect(restart).not.toHaveBeenCalled();
    expect(service.viewState.isRunning).toBe(true);
  }
  return { ...fixture, requests, tar, unchanged };
}

test("an update runs the new version", async () => {
  const { owner, lines, places, service, requests } = await installed();
  expect(await owner("update")).toBe(0);
  expect(lines).toEqual(["Updated to 0.2.0."]);
  expect(requests).toContain("/asset");
  expect(await versionAt(places.current)).toBe("0.2.0");
  expect(await versionAt(places.previous)).toBe("0.1.0");
  expect(await readFile(join(places.current, "program.js"), "utf8")).toBe("new");
  expect((await readdir(places.versions)).sort()).toEqual(["0.1.0", "0.2.0"]);
  expect(service.viewState.isRunning).toBe(true);
});

test("an update with the wrong version leaves the old version running", async () => {
  const { unchanged, tar } = await installed("version");
  await unchanged();
  expect(tar).toHaveBeenCalledOnce();
});

test("a damaged download changes nothing", async () => {
  const { unchanged, tar, requests } = await installed("damaged");
  await unchanged();
  expect(requests).toContain("/asset");
  expect(tar).not.toHaveBeenCalled();
});

test("a download that breaks off leaves no half version", async () => {
  const { unchanged, tar, requests } = await installed("cut");
  await unchanged();
  expect(requests).toContain("/asset");
  expect(tar).not.toHaveBeenCalled();
});

test.each(["tar", "copy"])("a full disk leaves the old version running", async (fault) => {
  const { unchanged, tar } = await installed(fault);
  await unchanged();
  expect(tar).toHaveBeenCalledOnce();
  expect((await tar.mock.results[0]?.value)?.code).toBe(fault === "tar" ? 1 : 0);
});

test("an older newest release is not an update", async () => {
  const { owner, lines, requests } = await installed("older");
  expect(await owner("update")).toBe(0);
  expect(lines).toEqual(["This is already the newest version, 0.1.0."]);
  expect(requests.some((path) => path.includes("/download/"))).toBe(false);
});

test("a player that is too old can be updated", async () => {
  const { owner, service, places } = await installed();
  Object.assign(service.viewState, { isRunning: false, exitStatus: 20 });
  expect(await owner("update")).toBe(0);
  expect(await versionAt(places.current)).toBe("0.2.0");
  expect(service.viewState.isRunning).toBe(true);
});

test("back and back again change places", async () => {
  const { owner, lines, places } = await installed();
  await owner("back");
  expect(lines).toEqual(["There is no earlier version here."]);
  expect(await owner("update")).toBe(0);
  for (const [current, previous] of [
    ["0.1.0", "0.2.0"],
    ["0.2.0", "0.1.0"],
  ]) {
    expect(await owner("back")).toBe(0);
    expect(await versionAt(places.current)).toBe(current);
    expect(await versionAt(places.previous)).toBe(previous);
  }
});

test.each([true, false])(
  "a failed switch reports whether the old version is ready (%s)",
  async (oldReady) => {
    const { owner, service, lines } = await installed();
    service.ready.delete("0.2.0");
    if (!oldReady) service.ready.clear();
    expect(await owner("update")).toBe(1);
    expect(lines).toEqual([
      oldReady
        ? "0.2.0 did not start. 0.1.0 is running again. To see why: journalctl --user -u mueue -n 50"
        : "Neither 0.2.0 nor 0.1.0 started. To see why: journalctl --user -u mueue -n 50 Then try: mueue update",
    ]);
  },
);

test("an interrupted download is cleared before the next download", async () => {
  const { owner, places, inputs } = await installed();
  const abandoned = await mkdtemp(join(places.versions, ".download-"));
  await writeFile(join(abandoned, archive), "partial");
  await mkdir(join(places.versions, ".download-keep"));
  await writeFile(join(places.versions, ".download-ABC123"), "keep");
  const request = inputs.fetch;
  let before: string[] = [];
  inputs.fetch = async (input, init) => {
    if (String(input).endsWith("SHA256SUMS")) before = await readdir(places.versions);
    return request(input, init);
  };
  expect(await owner("update")).toBe(0);
  expect(before.map((name) => join(places.versions, name))).not.toContain(abandoned);
  expect((await readdir(places.versions)).sort()).toEqual([
    ".download-ABC123",
    ".download-keep",
    "0.1.0",
    "0.2.0",
  ]);
});
