import { expect, test } from "vitest";
import { PageLife, SoundPage } from "../src/sound-page-rules.js";
import { Clock } from "./clock.ts";

type Call = [string, ...unknown[]];

function standIn() {
  const clock = new Clock();
  const calls: Call[] = [];
  const reports: unknown[] = [];
  let time = 0;
  const player = {
    loadVideoById: (videoId: string, startSeconds: number) => {
      calls.push(["load", videoId, startSeconds]);
    },
    cueVideoById: (videoId: string, startSeconds: number) => {
      calls.push(["cue", videoId, startSeconds]);
    },
    playVideo: () => {
      calls.push(["play"]);
    },
    pauseVideo: () => {
      calls.push(["pause"]);
    },
    stopVideo: () => {
      calls.push(["stop"]);
    },
    setVolume: (percent: number) => {
      calls.push(["volume", percent]);
    },
    seekTo: (seconds: number) => {
      calls.push(["seek", seconds]);
    },
    getCurrentTime: () => time,
  };
  const page = new SoundPage(player, clock, (event) => {
    reports.push(event);
  });
  return {
    clock,
    calls,
    reports,
    page,
    setTime: (seconds: number) => {
      time = seconds;
    },
  };
}

const PLAY = {
  call: "play" as const,
  play: "play-1",
  videoId: "A1b2C3d4E_5",
  fromSeconds: 8,
  isPaused: false,
};

test("started means the state playing", () => {
  const { page, reports } = standIn();
  page.obey(PLAY);
  page.stateChanged(3);
  expect(reports).toEqual([]);
  page.stateChanged(1);
  expect(reports).toEqual([{ type: "started", play: "play-1" }]);
});

test("an unpaused song that stays cued is told to play again", () => {
  const { page, calls, reports } = standIn();
  page.obey(PLAY);
  page.stateChanged(5);
  expect(calls).toContainEqual(["play"]);
  expect(reports).toEqual([]);
  page.stateChanged(2);
  expect(calls.filter((call) => call[0] === "play").length).toBeGreaterThan(1);
  expect(reports).toEqual([]);
});

test("a start that is meant to be paused counts cued as started", () => {
  const { page, calls, reports } = standIn();
  page.obey({ ...PLAY, isPaused: true });
  expect(calls).toContainEqual(["cue", "A1b2C3d4E_5", 8]);
  expect(calls.some((call) => call[0] === "load")).toBe(false);
  page.stateChanged(5);
  expect(reports).toEqual([{ type: "started", play: "play-1" }]);
});

test("a pause that arrives after loading still lets cued or paused count as started", () => {
  const { page, reports } = standIn();
  page.obey(PLAY);
  page.obey({ call: "pause" });
  page.stateChanged(2);
  expect(reports).toEqual([{ type: "started", play: "play-1" }]);
});

test("ended counts only after started", () => {
  const { page, reports } = standIn();
  page.obey(PLAY);
  page.stateChanged(0);
  expect(reports).toEqual([]);
  page.stateChanged(1);
  page.stateChanged(0);
  expect(reports).toEqual([
    { type: "started", play: "play-1" },
    { type: "ended", play: "play-1" },
  ]);
});

test("events of an earlier play are dropped", () => {
  const { page, reports } = standIn();
  page.obey(PLAY);
  page.obey({ ...PLAY, play: "play-2", videoId: "B2c3D4e5F_6" });
  page.stateChanged(1);
  expect(reports).toEqual([{ type: "started", play: "play-2" }]);
});

test("an error after the start is still failed", () => {
  const { page, reports } = standIn();
  page.obey(PLAY);
  page.stateChanged(1);
  page.failed(150);
  expect(reports).toEqual([
    { type: "started", play: "play-1" },
    { type: "failed", play: "play-1", why: "This song cannot be played outside YouTube" },
  ]);
});

test("errors 101 and 150 cannot be played outside YouTube", () => {
  for (const code of [101, 150]) {
    const { page, reports } = standIn();
    page.obey(PLAY);
    page.failed(code);
    expect(reports).toEqual([
      { type: "failed", play: "play-1", why: "This song cannot be played outside YouTube" },
    ]);
  }
});

test("errors 2 and 100 mean the song is not available", () => {
  for (const code of [2, 100]) {
    const { page, reports } = standIn();
    page.obey(PLAY);
    page.failed(code);
    expect(reports).toEqual([
      { type: "failed", play: "play-1", why: "This song is not available" },
    ]);
  }
});

test("any other error means the player had a problem", () => {
  const { page, reports } = standIn();
  page.obey(PLAY);
  page.failed(5);
  expect(reports).toEqual([{ type: "failed", play: "play-1", why: "The player had a problem" }]);
});

test("the same play arriving again does not restart a song already playing", () => {
  const { page, calls } = standIn();
  page.obey(PLAY);
  page.stateChanged(1);
  page.obey(PLAY);
  expect(calls.filter((call) => call[0] === "load")).toHaveLength(1);
});

test("volume is kept when the same play arrives again", () => {
  const { page, calls } = standIn();
  page.obey({ call: "setVolume", percent: 30 });
  page.obey(PLAY);
  page.obey({ call: "setVolume", percent: 30 });
  page.obey(PLAY);
  expect(calls.filter((call) => call[0] === "volume").at(-1)).toEqual(["volume", 30]);
});

test("position is reported every 5 seconds", () => {
  const { page, clock, reports, setTime } = standIn();
  page.obey(PLAY);
  page.stateChanged(1);
  reports.length = 0;
  setTime(5);
  clock.advance(5_000);
  expect(reports).toEqual([{ type: "position", play: "play-1", seconds: 5 }]);
  setTime(10);
  clock.advance(5_000);
  expect(reports).toEqual([
    { type: "position", play: "play-1", seconds: 5 },
    { type: "position", play: "play-1", seconds: 10 },
  ]);
});

test("a paused song that is meant to play is told to play again", () => {
  const { page, calls, reports } = standIn();
  page.obey(PLAY);
  page.stateChanged(1);
  page.stateChanged(2);
  expect(calls.at(-1)).toEqual(["play"]);
  expect(reports).toEqual([{ type: "started", play: "play-1" }]);
});

test("a song that plays although it should be paused is paused", () => {
  const { page, calls, reports } = standIn();
  page.obey(PLAY);
  page.obey({ call: "pause" });
  page.stateChanged(3);
  page.stateChanged(1);
  expect(calls.at(-1)).toEqual(["pause"]);
  expect(calls.filter(([name]) => name === "pause")).toHaveLength(2);
  expect(reports).toEqual([{ type: "started", play: "play-1" }]);
});

test("a finished song that arrives again is reported again, not played again", () => {
  const { page, calls, reports } = standIn();
  page.obey(PLAY);
  page.stateChanged(1);
  page.stateChanged(0);
  page.obey(PLAY);
  expect(calls.filter(([name]) => name === "load")).toHaveLength(1);
  expect(reports.slice(1)).toEqual([
    { type: "ended", play: "play-1" },
    { type: "ended", play: "play-1" },
  ]);
});

test("a song that starts at the beginning instead of its position is moved there once", () => {
  const { page, calls, setTime } = standIn();
  page.obey({ ...PLAY, fromSeconds: 238 });
  setTime(0);
  page.stateChanged(1);
  page.stateChanged(3);
  page.stateChanged(1);
  expect(calls.filter(([name]) => name === "seek")).toEqual([["seek", 238]]);
});

test("a song that starts where it should is not moved", () => {
  const { page, calls, setTime } = standIn();
  page.obey({ ...PLAY, fromSeconds: 238 });
  setTime(237.4);
  page.stateChanged(1);
  expect(calls.some(([name]) => name === "seek")).toBe(false);
});

function lifeStandIn() {
  const clock = new Clock();
  const reports: unknown[] = [];
  let reloads = 0;
  const life = new PageLife(
    clock,
    (event) => {
      reports.push(event);
    },
    () => {
      reloads += 1;
    },
  );
  return {
    clock,
    reports,
    life,
    reloads: () => reloads,
  };
}

test("a page says it is alive at once and every 5 seconds", () => {
  const { life, clock, reports } = lifeStandIn();
  life.connected();
  expect(reports).toEqual([{ type: "alive", isReady: false }]);
  clock.advance(5_000);
  expect(reports).toEqual([
    { type: "alive", isReady: false },
    { type: "alive", isReady: false },
  ]);
  clock.advance(5_000);
  expect(reports).toHaveLength(3);
});

test("it says it is ready once YouTube's player is", () => {
  const { life, reports } = lifeStandIn();
  life.connected();
  expect(reports.at(-1)).toEqual({ type: "alive", isReady: false });
  life.ready();
  expect(reports.at(-1)).toEqual({ type: "alive", isReady: true });
});

test("without YouTube's player it loads again after 30 seconds", () => {
  const { life, clock, reloads } = lifeStandIn();
  life.connected();
  clock.advance(29_999);
  expect(reloads()).toBe(0);
  clock.advance(1);
  expect(reloads()).toBe(1);
});

test("once ready it never loads again", () => {
  const { life, clock, reloads } = lifeStandIn();
  life.connected();
  life.ready();
  clock.advance(30_000);
  expect(reloads()).toBe(0);
});

test("a page that was told to leave is silent", () => {
  const { life, clock, reports, reloads } = lifeStandIn();
  life.connected();
  reports.length = 0;
  life.left();
  clock.advance(30_000);
  expect(reports).toEqual([]);
  expect(reloads()).toBe(0);
});
