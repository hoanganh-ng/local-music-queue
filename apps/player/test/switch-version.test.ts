import { existsSync, lstatSync, readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { entryId, personId, playId } from "@lmq/core/domain/ids.ts";
import { Playback } from "@lmq/core/domain/playback.ts";
import { parseVideoId } from "@lmq/core/domain/song.ts";
import { afterEach, expect, test, vi } from "vitest";
import { type Places, placesIn } from "../src/installed/places.ts";
import type { Service } from "../src/installed/service.ts";
import { beginSwitch, finishSwitch, type SwitchFiles } from "../src/installed/switch-version.ts";
import { addVersion, pointTo, versionAt } from "../src/installed/versions.ts";
import { waitUntilReady } from "../src/installed/wait-until-ready.ts";
import { startPlayer } from "../src/main.ts";
import { writeState } from "../src/state-file.ts";
import { parseVersion, type Version } from "../src/version.ts";
import { memoryService } from "./memory-service.ts";
import { writeStandInBrowser } from "./stand-in-browser.ts";
import { type StandIn, startStandIn, until } from "./stand-in-server.ts";

vi.mock(import("node:fs/promises"), async (original) => {
  const fs = await original();
  return { ...fs, writeFile: vi.fn(fs.writeFile) };
});

const parsedVideo = parseVideoId("A1b2C3d4E_5");
if (parsedVideo === null) throw new Error("Bad fixture video");
const VIDEO = parsedVideo;

const roots: string[] = [];
const stops: (() => Promise<void>)[] = [];
let server: StandIn | undefined;

async function standInScreen() {
  const folder = await mkdtemp(join(tmpdir(), "lmq-screen-"));
  roots.push(folder);
  const screen =
    '#!/usr/bin/env node\nrequire("node:fs").writeSync(3, "7\\n");\nsetInterval(() => {}, 1000);\n';
  await writeFile(join(folder, "Xvfb"), screen, { mode: 0o755 });
  vi.stubEnv("PATH", `${folder}:${process.env.PATH}`);
}

afterEach(async () => {
  vi.mocked(writeFile).mockClear();
  vi.unstubAllEnvs();
  for (const stop of stops.splice(0)) await stop();
  await server?.close();
  server = undefined;
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

function version(text: string): Version {
  const parsed = parseVersion(text);
  if (parsed === null) throw new Error("Expected a version");
  return parsed;
}

async function installed(options: {
  versions: readonly string[];
  current: string;
  previous?: string;
}): Promise<{ places: Places; home: string; runtime: string }> {
  const root = await mkdtemp(join(tmpdir(), "lmq-switch-"));
  roots.push(root);
  const home = join(root, "a home");
  const runtime = join(root, "run");
  await mkdir(home);
  const places = placesIn(home, runtime);
  await mkdir(places.versions, { recursive: true });
  for (const name of options.versions) {
    const from = join(root, `from-${name}`);
    await mkdir(from);
    await writeFile(join(from, "program.js"), name);
    await addVersion(places, from, version(name));
  }
  await pointTo(places.current, `versions/${options.current}`);
  if (options.previous !== undefined) {
    await pointTo(places.previous, `versions/${options.previous}`);
  }
  return { places, home, runtime };
}

async function leftover(places: Places): Promise<string[]> {
  return (await readdir(places.versions)).sort();
}

function readyNow(ready: ReadonlySet<string>) {
  return async (asked: Version, limitMs: number) => {
    expect(limitMs).toBe(60_000);
    return ready.has(asked);
  };
}

test("a switch that gets ready keeps the two versions and links the older as previous", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  service.ready.add("0.1.0");
  service.ready.add("0.2.0");
  const result = await beginSwitch(places, service, version("0.2.0"));
  expect(result).toEqual({ outcome: "switched", from: "0.1.0", to: "0.2.0" });
  expect(await versionAt(places.current)).toBe("0.2.0");
  expect(await versionAt(places.previous)).toBe("0.1.0");
  expect(await versionAt(places.switcher)).toBe("0.1.0");
  expect(await leftover(places)).toEqual(["0.1.0", "0.2.0"]);
});

test("a version that never gets ready is taken back", async () => {
  const { places } = await installed({
    versions: ["0.1.0", "0.2.0"],
    current: "0.1.0",
    previous: "0.0.9",
  });
  await mkdir(join(places.versions, "0.0.9"));
  const service = memoryService(places);
  service.ready.add("0.1.0");
  const result = await beginSwitch(places, service, version("0.2.0"));
  expect(result).toEqual({ outcome: "returned", from: "0.1.0", to: "0.2.0" });
  expect(await versionAt(places.current)).toBe("0.1.0");
  expect(await versionAt(places.previous)).toBe("0.0.9");
  expect(await leftover(places)).toEqual(["0.0.9", "0.1.0"]);
});

test("a version that never gets ready stays when it was previous", async () => {
  const { places } = await installed({
    versions: ["0.1.0", "0.2.0"],
    current: "0.1.0",
    previous: "0.2.0",
  });
  const service = memoryService(places);
  service.ready.add("0.1.0");
  const result = await beginSwitch(places, service, version("0.2.0"));
  expect(result.outcome).toBe("returned");
  expect(await versionAt(places.current)).toBe("0.1.0");
  expect(await versionAt(places.previous)).toBe("0.2.0");
  expect(await leftover(places)).toEqual(["0.1.0", "0.2.0"]);
});

test("neither version ready is said so", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  const result = await beginSwitch(places, service, version("0.2.0"));
  expect(result).toEqual({ outcome: "neither", from: "0.1.0", to: "0.2.0" });
  expect(await versionAt(places.current)).toBe("0.1.0");
  expect(await leftover(places)).toEqual(["0.1.0"]);
});

test("a restart that is refused counts as not ready", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  service.ready.add("0.1.0");
  service.refuseRestart = true;
  await pointTo(places.switcher, "versions/0.1.0");
  await writeFile(
    places.switchFile,
    JSON.stringify({ from: "0.1.0", to: "0.2.0", step: "trying" }),
  );
  await finishSwitch({
    places,
    service,
    isReady: readyNow(new Set(["0.1.0", "0.2.0"])),
  });
  const last = JSON.parse(await readFile(places.lastSwitch, "utf8")) as { step: string };
  expect(last.step).toBe("returned");
  expect(await versionAt(places.current)).toBe("0.1.0");
});

test("a switch.json that cannot be read is removed and nothing is switched", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  await writeFile(places.switchFile, "{");
  const service = memoryService(places);
  await finishSwitch({
    places,
    service,
    isReady: async () => true,
  });
  expect(existsSync(places.switchFile)).toBe(false);
  expect(await versionAt(places.current)).toBe("0.1.0");
  expect(await leftover(places)).toEqual(["0.1.0", "0.2.0"]);
});

test("beginSwitch throws when to is the version already in use", async () => {
  const { places } = await installed({ versions: ["0.1.0"], current: "0.1.0" });
  const service = memoryService(places);
  await expect(beginSwitch(places, service, version("0.1.0"))).rejects.toThrow();
});

test("only a valid switch between two different versions can change anything", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  const restart = vi.spyOn(service, "restart");
  const record = { from: "0.1.0", to: "0.2.0", step: "trying" };
  for (const bad of [
    { ...record, from: "../bad", step: "returning" },
    { ...record, to: "../bad", step: "switched" },
    { ...record, to: ["0.2.0"] },
    { ...record, to: "0.1.0" },
    { ...record, step: "unknown" },
  ]) {
    await writeFile(places.switchFile, JSON.stringify(bad));
    await finishSwitch({ places, service, isReady: async () => true });
    expect(existsSync(places.switchFile)).toBe(false);
    expect(existsSync(places.lastSwitch)).toBe(false);
    expect(await versionAt(places.current)).toBe("0.1.0");
    expect(await versionAt(places.previous)).toBeNull();
    expect(await leftover(places)).toEqual(["0.1.0", "0.2.0"]);
  }
  expect(restart).not.toHaveBeenCalled();
});

test("the switcher and trying record are in place before starting the unit", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  service.ready.add("0.2.0");
  const run = service.runSwitch;
  service.runSwitch = async () => {
    expect(await versionAt(places.switcher)).toBe("0.1.0");
    expect(await versionAt(places.current)).toBe("0.1.0");
    expect(JSON.parse(await readFile(places.switchFile, "utf8"))).toEqual({
      from: "0.1.0",
      to: "0.2.0",
      step: "trying",
    });
    await run();
  };
  await beginSwitch(places, service, version("0.2.0"));
  expect(existsSync(places.switchFile)).toBe(false);
  expect(JSON.parse(await readFile(places.lastSwitch, "utf8"))).toEqual({
    from: "0.1.0",
    to: "0.2.0",
    step: "switched",
  });
});

test("an earlier result cannot answer for an unfinished switch", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  service.finishOnSwitch = false;
  await writeFile(
    places.lastSwitch,
    JSON.stringify({ from: "0.1.0", to: "0.2.0", step: "returned" }),
  );
  await expect(beginSwitch(places, service, version("0.2.0"))).rejects.toThrow();
  expect(existsSync(places.switchFile)).toBe(true);
});

test("the earlier result is gone before asking for another switch of the same versions", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  const record = { from: "0.1.0", to: "0.2.0", step: "switched" };
  await writeFile(places.lastSwitch, JSON.stringify(record));
  let hadResult = true;
  service.runSwitch = async () => {
    hadResult = existsSync(places.lastSwitch);
    await rm(places.switchFile);
  };
  await expect(beginSwitch(places, service, version(record.to))).rejects.toThrow("did not finish");
  expect(hadResult).toBe(false);
});

test.each([
  [["0.2.0"], ["trying", "switched"]],
  [["0.1.0"], ["trying", "returning", "returned"]],
  [[], ["trying", "returning", "neither"]],
])("each switch record is flushed before it counts with %j ready", async (ready, steps) => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  for (const name of ready) service.ready.add(name);
  await beginSwitch(places, service, version("0.2.0"));
  const records = vi
    .mocked(writeFile)
    .mock.calls.filter(([path]) => path === `${places.switchFile}.part`);
  expect(records.map(([, body]) => JSON.parse(String(body)).step)).toEqual(steps);
  for (const [, , options] of records) expect(options).toMatchObject({ flush: true });
});

test("a matching ready file is removed before each restart", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  const stale = (name: string) =>
    writeState(places.state, { version: version(name), isReady: true, cloud: { type: "paired" } });
  await mkdir(join(places.state, ".."), { recursive: true });
  await stale("0.2.0");
  const seen: boolean[] = [];
  service.restart = async () => {
    seen.push(existsSync(places.state));
  };
  service.runSwitch = () =>
    finishSwitch({
      places,
      service,
      async isReady(asked) {
        const ready = await waitUntilReady({
          path: places.state,
          version: asked,
          limitMs: 0,
          now: () => 0,
          sleep: async () => {},
        });
        if (asked === "0.2.0") await stale("0.1.0");
        return ready;
      },
    });
  expect((await beginSwitch(places, service, version("0.2.0"))).outcome).toBe("neither");
  expect(seen).toEqual([false, false]);
});

test("a state file that cannot be cleared cannot prove readiness or prevent rollback", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  await mkdir(places.state, { recursive: true });
  const service = memoryService(places);
  const starts: (Version | null)[] = [];
  service.restart = async () => {
    starts.push(await versionAt(places.current));
  };
  const isReady = vi.fn(async () => true);
  service.runSwitch = () => finishSwitch({ places, service, isReady });
  expect((await beginSwitch(places, service, version("0.2.0"))).outcome).toBe("neither");
  expect(isReady).not.toHaveBeenCalled();
  expect(starts.at(-1)).toBe("0.1.0");
});

test.each(["always", "until restarted", "links only"])(
  "a full disk after trial startup cannot prevent the old player restarting (%s)",
  async (failure) => {
    const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
    const service = memoryService(places);
    const starts: (Version | null)[] = [];
    const writes: number[] = [];
    const full = Object.assign(new Error("disk full"), { code: "ENOSPC" });
    service.restart = async () => {
      starts.push(await versionAt(places.current));
    };
    const files: SwitchFiles = {
      ...fs,
      async symlink(target, link) {
        if (starts.length) throw full;
        await fs.symlink(target, link);
      },
      async writeFile(path, body, options) {
        writes.push(starts.length);
        if (
          starts.length &&
          (failure === "always" || (failure === "until restarted" && starts.length === 1))
        )
          throw full;
        await writeFile(path, body, options);
      },
    };
    service.runSwitch = () =>
      finishSwitch({ places, service, files, isReady: readyNow(new Set(["0.1.0"])) });
    const result = beginSwitch(places, service, version("0.2.0"));
    if (failure === "always") await expect(result).rejects.toBe(full);
    else expect((await result).outcome).toBe("returned");
    expect(starts).toEqual(["0.2.0", "0.1.0"]);
    expect(await versionAt(places.current)).toBe("0.1.0");
    expect(writes).toEqual([1, 2]);
  },
);

test("two refused restarts never consult a ready state", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  service.restart = async () => {
    throw new Error("refused");
  };
  const isReady = vi.fn(async () => true);
  await writeFile(
    places.switchFile,
    JSON.stringify({ from: "0.1.0", to: "0.2.0", step: "trying" }),
  );
  await finishSwitch({ places, service, isReady });
  expect(isReady).not.toHaveBeenCalled();
  expect(JSON.parse(await readFile(places.lastSwitch, "utf8")).step).toBe("neither");
});

test("a decision is not taken back when the new version is not ready later", async () => {
  const { places } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const service = memoryService(places);
  await writeFile(
    places.switchFile,
    JSON.stringify({ from: "0.1.0", to: "0.2.0", step: "trying" }),
  );
  const cut = interruptAfter(service, () => {
    if (!existsSync(places.switchFile)) return false;
    return JSON.parse(readFileSync(places.switchFile, "utf8")).step === "switched";
  });
  await expect(
    finishSwitch({ places, ...cut, isReady: readyNow(new Set(["0.2.0"])) }),
  ).rejects.toThrow("cut");
  const restart = vi.spyOn(service, "restart");
  await finishSwitch({ places, service, isReady: async () => false });
  expect(restart).not.toHaveBeenCalled();
  expect(JSON.parse(await readFile(places.lastSwitch, "utf8")).step).toBe("switched");
  expect(await versionAt(places.current)).toBe("0.2.0");
  expect(await versionAt(places.previous)).toBe("0.1.0");
});

function interruptAfter(service: Service, stop: () => boolean) {
  let interrupted = false;
  function checkPower() {
    // Even a recovery attempt must stop at the cut.
    if (interrupted) throw new Error("cut");
  }
  const changed = () => {
    if (stop()) {
      interrupted = true;
      throw new Error("cut");
    }
  };
  const files: SwitchFiles = {
    async writeFile(path, body, options) {
      checkPower();
      await fs.writeFile(path, body, options);
      changed();
    },
    async rename(from, to) {
      checkPower();
      await fs.rename(from, to);
      changed();
    },
    async symlink(target, link) {
      checkPower();
      await fs.symlink(target, link);
      changed();
    },
    async rm(path, options) {
      checkPower();
      const existed = lstatSync(path, { throwIfNoEntry: false });
      await fs.rm(path, options);
      if (existed) changed();
    },
  };
  return {
    files,
    service: {
      ...service,
      async restart() {
        checkPower();
        await service.restart();
        changed();
      },
    },
  };
}

test("a switch cut off after any step ends complete when it runs again", {
  timeout: 30_000,
}, async () => {
  await cutOff("switch");
  await cutOff("return");
  await cutOff("back");
  await cutOff("neither");
});

async function cutOff(kind: "switch" | "return" | "back" | "neither") {
  const from = "0.2.0";
  const to = kind === "back" ? "0.1.0" : "0.3.0";
  const previous = "0.1.0";
  const switched = kind === "switch" || kind === "back";
  const outcome = switched ? "switched" : kind === "return" ? "returned" : "neither";
  const ready = readyNow(new Set(switched ? [from, to] : kind === "return" ? [from] : []));
  for (let n = 1; ; n++) {
    const { places } = await installed({
      versions: [...new Set([previous, from, to])],
      current: from,
      previous,
    });
    const service = memoryService(places);
    await pointTo(places.switcher, `versions/${from}`);
    await writeFile(places.switchFile, JSON.stringify({ from, to, step: "trying" }));
    let changes = 0;
    const cut = interruptAfter(service, () => ++changes === n);
    const rename = cut.files.rename;
    cut.files.rename = async (source, target) => {
      if (target === places.current && (await versionAt(places.current)) === from)
        expect(await versionAt(`${places.current}.old`)).toBe(from);
      await rename(source, target);
    };
    let completed = false;
    try {
      await finishSwitch({ places, ...cut, isReady: ready });
      completed = true;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "cut") throw error;
      await finishSwitch({ places, service: memoryService(places), isReady: ready });
    }
    expect(JSON.parse(await readFile(places.lastSwitch, "utf8"))).toEqual({
      from,
      to,
      step: outcome,
    });
    expect(await versionAt(places.current)).toBe(switched ? to : from);
    expect(await versionAt(places.previous)).toBe(switched ? from : previous);
    expect(await leftover(places)).toEqual([from, switched ? to : previous].sort());
    expect(existsSync(places.switchFile)).toBe(false);
    expect(await readdir(places.folder)).not.toContain("current.old");
    expect((await readdir(places.folder)).filter((name) => name.endsWith(".part"))).toEqual([]);
    if (completed) {
      expect(changes).toBeGreaterThan(0);
      return;
    }
  }
}

function playingRoom() {
  const playback = Playback.empty();
  for (const id of [VIDEO, "B2c3D4e5F_6"]) {
    const videoId = parseVideoId(id);
    if (videoId === null) throw new Error("Bad video");
    playback.queue.add({
      id: entryId(id),
      addedBy: personId("guest"),
      song: { videoId, title: "Song", channel: "Artist", durationSeconds: 90 },
    });
  }
  const play = playback.startNext(playId("play-1"), 0);
  if (play === null) throw new Error("No song");
  playback.confirmStarted(play.id, 0);
  play.rememberPositionAtLoss(12_000);
  return playback;
}

test("a version that does not get ready leaves the room as it was", {
  timeout: 30_000,
}, async () => {
  await standInScreen();
  const cloud = await startStandIn();
  server = cloud;
  const { places, home } = await installed({ versions: ["0.1.0", "0.2.0"], current: "0.1.0" });
  const binary = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
  await writeFile(join(places.folder, binary), "#!/bin/sh\n");
  await mkdir(join(places.state, ".."), { recursive: true });
  const playback = playingRoom();
  const before = playback.toSnapshot();
  const playFile = join(home, "play.json");
  const aliveFile = join(home, "alive.json");
  const service = memoryService(places);
  const exits: number[] = [];
  let player: Awaited<ReturnType<typeof startPlayer>> | undefined;
  let stateSaved = Promise.resolve();
  stops.push(async () => {
    await player?.stop();
    await stateSaved;
  });
  service.restart = async () => {
    await player?.stop();
    await stateSaved;
    const running = await versionAt(places.current);
    if (!running) throw new Error("No version");
    const browser = await writeStandInBrowser(home, {
      argsFile: join(home, "args.json"),
      openPage: true,
      aliveFile,
      playFile,
      ...(running === "0.2.0" ? { isReadyFile: join(home, "never-ready") } : {}),
    });
    player = await startPlayer({
      home,
      address: cloud.address,
      browser,
      print: () => undefined,
      exit: (code) => {
        exits.push(code);
      },
      limits: { profileMs: 5_000, earlyExitMs: 50, pageMs: 5_000, closeMs: 1_000 },
      onState: (state) => {
        stateSaved = writeState(places.state, { ...state, version: running });
      },
    });
    await stateSaved;
  };

  service.runSwitch = () =>
    finishSwitch({
      places,
      service,
      async isReady(version, limitMs) {
        if (version === "0.2.0") {
          await until(() => existsSync(aliveFile), 5_000);
          await rm(aliveFile);
          await until(() => existsSync(aliveFile), 5_000);
          expect(JSON.parse(await readFile(aliveFile, "utf8"))).toEqual({ isReady: false });
          expect(player?.browserPid()).toBeTypeOf("number");
          expect(cloud.sockets.length).toBe(0);
          let now = 0;
          return waitUntilReady({
            path: places.state,
            version,
            limitMs,
            now: () => now,
            sleep: async (ms) => {
              now += ms;
            },
          });
        }
        await until(() => cloud.sockets.length === 1, 5_000);
        const socket = cloud.sockets[0];
        if (!socket) throw new Error("No socket");
        socket.send(JSON.stringify({ type: "in-room", room: "room-1" }));
        await until(() => socket.received.length > 0, 5_000);
        expect(JSON.parse(socket.received[0] ?? "")).toEqual({ type: "hello", held: null });
        playback.playerReturned(null, 72_000);
        const play = playback.current;
        if (!play) throw new Error("No play");
        socket.send(
          JSON.stringify({
            type: "playback",
            number: 1,
            volume: 100,
            isPaused: false,
            play: {
              id: play.id,
              videoId: play.entry.song.videoId,
              fromSeconds: play.positionSeconds(72_000),
            },
          }),
        );
        await until(() => socket.received.some((text) => text.includes('"type":"started"')), 5_000);
        expect(JSON.parse(socket.received[1] ?? "")).toMatchObject({
          type: "started",
          play: "play-1",
        });
        playback.confirmStarted(play.id, 72_000);
        await stateSaved;
        return waitUntilReady({
          path: places.state,
          version,
          limitMs,
          now: () => performance.now(),
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        });
      },
    });
  expect((await beginSwitch(places, service, version("0.2.0"))).outcome).toBe("returned");
  expect(cloud.sockets.length).toBe(1);
  expect(exits).toEqual([]);
  expect(JSON.parse(await readFile(playFile, "utf8"))).toMatchObject({
    call: "play",
    play: "play-1",
    videoId: VIDEO,
    fromSeconds: 12,
  });
  expect(playback.toSnapshot()).toMatchObject({
    queue: before.queue,
    failuresInARow: before.failuresInARow,
  });
});
test("waitUntilReady is the real isReady for a switch", async () => {
  const { places } = await installed({ versions: ["0.2.0"], current: "0.2.0" });
  await mkdir(join(places.state, ".."), { recursive: true });
  const waiting = waitUntilReady({
    path: places.state,
    version: version("0.2.0"),
    limitMs: 2_000,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  const service = memoryService(places);
  service.ready.add("0.2.0");
  await service.restart();
  expect(await waiting).toBe(true);
});
