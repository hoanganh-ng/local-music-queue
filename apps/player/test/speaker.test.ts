import { mkdtempSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PlayId, playId } from "@lmq/core/domain/ids.ts";
import { parseVideoId, type VideoId } from "@lmq/core/domain/song.ts";
import { afterEach, expect, test } from "vitest";
import { AskedSong } from "../src/asked-song.ts";
import {
  type PlaybackCommand,
  type PlayReport,
  type Sound,
  type SoundEvent,
  Speaker,
} from "../src/speaker.ts";
import { Clock } from "./clock.ts";

const video = (id: string): VideoId => {
  const parsed = parseVideoId(id);
  if (parsed === null) throw new Error("Bad fixture video");
  return parsed;
};

const VIDEO = video("A1b2C3d4E_5");
const OTHER = video("B2c3D4e5F_6");

function command(
  number: number,
  play: string | null,
  changes: Partial<PlaybackCommand> = {},
): PlaybackCommand {
  return {
    number,
    play: play === null ? null : { id: playId(play), videoId: VIDEO, fromSeconds: 0 },
    isPaused: false,
    volume: 100,
    ...changes,
  };
}

function standIn() {
  const clock = new Clock();
  const calls: string[] = [];
  const reports: PlayReport[] = [];
  const sound: Sound = {
    play: (play, videoId, fromSeconds, isPaused) => {
      calls.push(`play ${play} ${videoId} ${fromSeconds} ${isPaused}`);
    },
    pause: () => {
      calls.push("pause");
    },
    resume: () => {
      calls.push("resume");
    },
    stop: () => {
      calls.push("stop");
    },
    setVolume: (percent) => {
      calls.push(`volume ${percent}`);
    },
  };
  const speaker = new Speaker({
    sound,
    report: (report) => {
      reports.push(report);
    },
    now: clock.now,
    later: clock.later,
    asked: new AskedSong(askedFolderSync()),
  });
  const hear = (event: SoundEvent) => speaker.hear(event);
  return { clock, calls, reports, speaker, hear };
}

function startedPlays(calls: readonly string[]): PlayId[] {
  return calls.flatMap((call) => {
    const match = /^play (\S+)/.exec(call);
    return match?.[1] === undefined ? [] : [playId(match[1])];
  });
}

test("replays follow's repeated and late commands and starts the same plays", () => {
  const { speaker, calls, hear } = standIn();
  const playA = command(1, "A");
  const playB = command(2, "B", { play: { id: playId("B"), videoId: OTHER, fromSeconds: 0 } });
  const repeatedA = command(1, "A", { isPaused: true, volume: 30 });
  for (const next of [playA, repeatedA, playB, playA]) {
    speaker.obey(next);
    const current = next.play;
    if (current !== null && calls.at(-1)?.startsWith("play ")) {
      hear({ type: "started", play: current.id });
    }
  }
  expect(startedPlays(calls)).toEqual([playId("A"), playId("B")]);
  expect(speaker.held).toMatchObject({ play: playId("B"), state: "sounding" });
  expect(calls).not.toContain("pause");
  expect(calls.filter((call) => call === "stop")).toHaveLength(1);
});

test("a volume change that overtakes a skip still starts the right song once", () => {
  const { speaker, calls, hear } = standIn();
  const one = command(1, "one");
  speaker.obey(one);
  hear({ type: "started", play: playId("one") });
  const skip = command(2, "two", { play: { id: playId("two"), videoId: OTHER, fromSeconds: 0 } });
  const volume = command(3, "two", {
    play: { id: playId("two"), videoId: OTHER, fromSeconds: 0 },
    volume: 20,
  });
  for (const next of [volume, skip, volume, skip]) speaker.obey(next);
  hear({ type: "started", play: playId("two") });
  expect(startedPlays(calls)).toEqual([playId("one"), playId("two")]);
  expect(calls.filter((call) => call.startsWith("volume ")).at(-1)).toBe("volume 20");
});

test("an older command that arrives late is ignored", () => {
  const { speaker, calls, hear } = standIn();
  speaker.obey(command(2, "B", { play: { id: playId("B"), videoId: OTHER, fromSeconds: 0 } }));
  hear({ type: "started", play: playId("B") });
  speaker.obey(command(1, "A", { isPaused: true, volume: 30 }));
  expect(startedPlays(calls)).toEqual([playId("B")]);
  expect(speaker.held).toMatchObject({ play: playId("B"), state: "sounding" });
  expect(calls).not.toContain("pause");
});

test("a finished play is not restarted", () => {
  const { speaker, calls, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  hear({ type: "ended", play: playId("A") });
  speaker.obey(command(2, "A"));
  expect(startedPlays(calls)).toEqual([playId("A")]);
  expect(calls).toContain("stop");
  expect(speaker.held).toEqual({ play: playId("A"), state: "ended" });
});

test("held is right in all five states", () => {
  const loading = standIn();
  loading.speaker.obey(command(1, "A"));
  expect(loading.speaker.held).toEqual({ play: playId("A"), state: "loading" });

  const sounding = standIn();
  sounding.speaker.obey(command(1, "A"));
  sounding.hear({ type: "started", play: playId("A") });
  sounding.hear({ type: "position", play: playId("A"), seconds: 4 });
  expect(sounding.speaker.held).toEqual({ play: playId("A"), state: "sounding", atSeconds: 4 });

  const paused = standIn();
  paused.speaker.obey(command(1, "A"));
  paused.hear({ type: "started", play: playId("A") });
  paused.hear({ type: "position", play: playId("A"), seconds: 3 });
  paused.speaker.obey(command(2, "A", { isPaused: true }));
  expect(paused.speaker.held).toEqual({ play: playId("A"), state: "paused", atSeconds: 3 });

  const ended = standIn();
  ended.speaker.obey(command(1, "A"));
  ended.hear({ type: "started", play: playId("A") });
  ended.hear({ type: "ended", play: playId("A") });
  expect(ended.speaker.held).toEqual({ play: playId("A"), state: "ended" });

  const failed = standIn();
  failed.speaker.obey(command(1, "A"));
  failed.hear({
    type: "failed",
    play: playId("A"),
    why: "This song is not available",
  });
  expect(failed.speaker.held).toEqual({
    play: playId("A"),
    state: "failed",
    hadStarted: false,
    why: "This song is not available",
  });
});

test("hadStarted is true for a song that failed later", () => {
  const { speaker, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  hear({ type: "failed", play: playId("A"), why: "The player had a problem" });
  expect(speaker.held).toEqual({
    play: playId("A"),
    state: "failed",
    hadStarted: true,
    why: "The player had a problem",
  });
});

test("pausing while loading still reports started", () => {
  const { speaker, reports, hear, calls } = standIn();
  speaker.obey(command(1, "A"));
  speaker.obey(command(2, "A", { isPaused: true }));
  hear({ type: "started", play: playId("A") });
  expect(reports).toEqual([{ type: "started", play: playId("A") }]);
  expect(speaker.held).toMatchObject({ state: "paused" });
  expect(calls).toContain("pause");
});

test("the 45-second limit stops a song that never started", () => {
  const { speaker, clock, reports, calls } = standIn();
  speaker.obey(command(1, "A"));
  clock.advance(44_999);
  expect(reports).toEqual([]);
  clock.advance(1);
  expect(calls).toContain("stop");
  expect(reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
  expect(speaker.held).toEqual({
    play: playId("A"),
    state: "failed",
    hadStarted: false,
    why: "The song took too long to start",
  });
});

test("no position report during normal playing for an hour", () => {
  const { speaker, clock, reports, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  reports.length = 0;
  for (let second = 5; second <= 3_600; second += 5) {
    clock.advance(5_000);
    hear({ type: "position", play: playId("A"), seconds: second });
  }
  expect(reports).toEqual([]);
});

test("a 2-second drift is not reported", () => {
  const { speaker, clock, reports, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  reports.length = 0;
  clock.advance(5_000);
  hear({ type: "position", play: playId("A"), seconds: 3 });
  expect(reports).toEqual([]);
});

test("stopping reports the last measurement only when more than two seconds old", () => {
  const { speaker, clock, reports, hear } = standIn();
  const play = playId("A");
  speaker.obey(command(1, play));
  hear({ type: "started", play });
  clock.advance(5_000);
  hear({ type: "position", play, seconds: 4.5 });
  clock.advance(2_000);
  speaker.reportLastPosition();
  expect(reports).toEqual([{ type: "started", play }]);
  clock.advance(1);
  speaker.reportLastPosition();
  expect(reports.slice(1)).toEqual([{ type: "position", play, seconds: 4.5 }]);
});

test("stopping after a pause and resume uses the measurement before the pause", () => {
  const { speaker, clock, reports, hear } = standIn();
  const play = playId("A");
  speaker.obey(command(1, play));
  hear({ type: "started", play });
  clock.advance(5_000);
  hear({ type: "position", play, seconds: 5 });
  clock.advance(1_000);
  speaker.obey(command(2, play, { isPaused: true }));
  speaker.obey(command(3, play));
  clock.advance(30_000);
  speaker.reportLastPosition();
  expect(reports.at(-1)).toEqual({ type: "position", play, seconds: 5 });
});

test.each(["loading", "paused", "ended", "failed"])(
  "stopping skips the position while the play is %s",
  (state) => {
    const { speaker, clock, reports, hear } = standIn();
    const play = playId("A");
    speaker.obey(command(1, play));
    if (state !== "loading") hear({ type: "started", play });
    clock.advance(5_000);
    hear({ type: "position", play, seconds: 5 });
    if (state === "paused") speaker.obey(command(2, play, { isPaused: true }));
    if (state === "ended") hear({ type: "ended", play });
    if (state === "failed") hear({ type: "failed", play, why: "The player had a problem" });
    clock.advance(30_000);
    speaker.reportLastPosition();
    expect(reports.filter((report) => report.type === "position")).toEqual([]);
  },
);

test("one position report after a 5-second stall", () => {
  const { speaker, clock, reports, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  reports.length = 0;
  clock.advance(5_000);
  hear({ type: "position", play: playId("A"), seconds: 5 });
  clock.advance(5_000);
  hear({ type: "position", play: playId("A"), seconds: 5 });
  expect(reports).toEqual([{ type: "position", play: playId("A"), seconds: 5 }]);
});

test("held sounding position follows the time since it started", () => {
  const { speaker, clock, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  clock.advance(10_000);
  expect(speaker.held).toEqual({ play: playId("A"), state: "sounding", atSeconds: 10 });
});

test("pausing keeps the position reached while sounding", () => {
  const { speaker, clock, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  clock.advance(8_000);
  speaker.obey(command(2, "A", { isPaused: true }));
  clock.advance(5_000);
  expect(speaker.held).toEqual({ play: playId("A"), state: "paused", atSeconds: 8 });
});

test("no play means stop and hold none", () => {
  const { speaker, calls, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  speaker.obey(command(2, null));
  expect(calls).toContain("stop");
  expect(speaker.held).toBeNull();
});

test("forget stops the sound and clears held", () => {
  const { speaker, calls, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  speaker.forget();
  expect(calls).toContain("stop");
  expect(speaker.held).toBeNull();
});

test("small stalls that add up are reported", () => {
  const { speaker, clock, reports, hear } = standIn();
  speaker.obey(command(1, "A"));
  hear({ type: "started", play: playId("A") });
  reports.length = 0;
  for (const seconds of [4, 8, 12]) {
    clock.advance(5_000);
    hear({ type: "position", play: playId("A"), seconds });
  }
  expect(reports).toEqual([{ type: "position", play: playId("A"), seconds: 12 }]);
});

test("a dropped play named again stops the sound and holds none", () => {
  const { speaker, calls, hear } = standIn();
  speaker.obey(command(1, "A"));
  speaker.obey(command(2, "B"));
  hear({ type: "started", play: playId("B") });
  speaker.obey(command(3, "A"));
  expect(calls.at(-1)).toBe("stop");
  expect(speaker.held).toBeNull();
});

test("a song that stands still for an hour is reported once, and once more when it goes on", () => {
  const { speaker, clock, reports } = standIn();
  speaker.obey(command(1, "play-1"));
  speaker.hear({ type: "started", play: playId("play-1") });
  const at = (seconds: number) => {
    clock.advance(5_000);
    speaker.hear({ type: "position", play: playId("play-1"), seconds });
  };
  at(5);
  for (let reading = 0; reading < 720; reading++) at(7);
  at(12);
  at(17);
  expect(reports.filter((report) => report.type === "position")).toEqual([
    { type: "position", play: playId("play-1"), seconds: 7 },
    { type: "position", play: playId("play-1"), seconds: 12 },
  ]);
});

const askedFolders: string[] = [];

afterEach(async () => {
  for (const folder of askedFolders.splice(0)) {
    await rm(folder, { recursive: true, force: true });
  }
});

function askedFolderSync(): string {
  const folder = mkdtempSync(join(tmpdir(), "lmq-asked-"));
  askedFolders.push(folder);
  return folder;
}

async function askedFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "lmq-asked-"));
  askedFolders.push(folder);
  return folder;
}

function askedSpeaker(folder: string, clock: Clock) {
  const calls: string[] = [];
  const reports: PlayReport[] = [];
  const sound: Sound = {
    play: (play, videoId, fromSeconds, isPaused) => {
      calls.push(`play ${play} ${videoId} ${fromSeconds} ${isPaused}`);
    },
    pause: () => {
      calls.push("pause");
    },
    resume: () => {
      calls.push("resume");
    },
    stop: () => {
      calls.push("stop");
    },
    setVolume: (percent) => {
      calls.push(`volume ${percent}`);
    },
  };
  const speaker = new Speaker({
    sound,
    report: (report) => {
      reports.push(report);
    },
    now: clock.now,
    later: clock.later,
    asked: new AskedSong(folder),
  });
  return { calls, reports, speaker };
}

test("a song asked for again after 20 seconds has 25 left", async () => {
  const folder = await askedFolder();
  const clock = new Clock();
  askedSpeaker(folder, clock).speaker.obey(command(1, "A"));
  clock.advance(20_000);
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(command(1, "A"));
  expect(again.calls.some((call) => call.startsWith("play "))).toBe(true);
  clock.advance(24_999);
  expect(again.reports).toEqual([]);
  clock.advance(1);
  expect(again.reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
});

test("a song that ends the player each time fails without another sound attempt on the first request at or after 45 seconds", async () => {
  const folder = await askedFolder();
  const clock = new Clock();
  askedSpeaker(folder, clock).speaker.obey(command(1, "A"));
  clock.advance(45_000);
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(command(1, "A"));
  expect(again.calls).toEqual([]);
  expect(again.reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
});

test("a song that ends the player each time fails within 45 seconds of the first time", async () => {
  const folder = await askedFolder();
  for (const at of [0, 20_000, 40_000]) {
    const clock = new Clock();
    clock.nowMs = at;
    const again = askedSpeaker(folder, clock);
    again.speaker.obey(command(1, "A"));
    expect(again.calls.some((call) => call.startsWith("play "))).toBe(true);
  }
  const clock = new Clock();
  clock.nowMs = 46_000;
  const last = askedSpeaker(folder, clock);
  last.speaker.obey(command(1, "A"));
  expect(last.calls).toEqual([]);
  expect(last.reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
});

test("a song asked for 45 seconds ago fails without a sound", async () => {
  const folder = await askedFolder();
  const clock = new Clock();
  askedSpeaker(folder, clock).speaker.obey(command(1, "A"));
  clock.advance(45_000);
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(command(1, "A"));
  expect(again.calls).toEqual([]);
  expect(again.reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
});

test("a song that had started gets its full time again", async () => {
  const folder = await askedFolder();
  const clock = new Clock();
  const first = askedSpeaker(folder, clock);
  first.speaker.obey(command(1, "A"));
  first.speaker.hear({ type: "started", play: playId("A") });
  clock.advance(20_000);
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(command(1, "A"));
  expect(again.calls.some((call) => call.startsWith("play "))).toBe(true);
  clock.advance(44_999);
  expect(again.reports).toEqual([]);
  clock.advance(1);
  expect(again.reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
});

test("another song starts its own time", async () => {
  const folder = await askedFolder();
  const clock = new Clock();
  askedSpeaker(folder, clock).speaker.obey(command(1, "A"));
  clock.advance(20_000);
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(
    command(1, "B", { play: { id: playId("B"), videoId: OTHER, fromSeconds: 0 } }),
  );
  expect(again.calls.some((call) => call.startsWith("play "))).toBe(true);
  clock.advance(44_999);
  expect(again.reports).toEqual([]);
  clock.advance(1);
  expect(again.reports).toEqual([
    { type: "failed", play: playId("B"), why: "The song took too long to start" },
  ]);
});

test("a broken file counts as never asked", async () => {
  const folder = await askedFolder();
  await writeFile(join(folder, "asked.json"), "not json");
  const clock = new Clock();
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(command(1, "A"));
  expect(again.calls.some((call) => call.startsWith("play "))).toBe(true);
  clock.advance(44_999);
  expect(again.reports).toEqual([]);
  clock.advance(1);
  expect(again.reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
});

test("a clock set back does not fail a song", async () => {
  const folder = await askedFolder();
  await writeFile(join(folder, "asked.json"), JSON.stringify({ play: "A", at: 50_000 }));
  const clock = new Clock();
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(command(1, "A"));
  expect(again.calls.some((call) => call.startsWith("play "))).toBe(true);
  clock.advance(44_999);
  expect(again.reports).toEqual([]);
});

test("a song asked for while paused counts the same way", async () => {
  const folder = await askedFolder();
  const clock = new Clock();
  askedSpeaker(folder, clock).speaker.obey(command(1, "A", { isPaused: true }));
  clock.advance(20_000);
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(command(1, "A", { isPaused: true }));
  expect(again.calls.some((call) => call.startsWith("play "))).toBe(true);
  clock.advance(24_999);
  expect(again.reports).toEqual([]);
  clock.advance(1);
  expect(again.reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
});

test("a failure does not forget the song", async () => {
  const folder = await askedFolder();
  const clock = new Clock();
  const first = askedSpeaker(folder, clock);
  first.speaker.obey(command(1, "A"));
  first.speaker.hear({
    type: "failed",
    play: playId("A"),
    why: "This song is not available",
  });
  clock.advance(20_000);
  const again = askedSpeaker(folder, clock);
  again.speaker.obey(command(1, "A"));
  expect(again.calls.some((call) => call.startsWith("play "))).toBe(true);
  clock.advance(24_999);
  expect(again.reports).toEqual([]);
  clock.advance(1);
  expect(again.reports).toEqual([
    { type: "failed", play: playId("A"), why: "The song took too long to start" },
  ]);
});
