import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { NewestOnly } from "../src/newest-only.ts";
import { beside } from "../src/yt-dlp-install.ts";
import { YtDlpRenewal } from "../src/yt-dlp-renewal.ts";
import { Clock } from "./clock.ts";
import { until } from "./stand-in-server.ts";

const RELEASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/";
const BINARY = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
const OLD = Buffer.from("old-yt-dlp");
const NEW = Buffer.from("new-yt-dlp");
const OLD_HASH = createHash("sha256").update(OLD).digest("hex");
const NEW_HASH = createHash("sha256").update(NEW).digest("hex");
const DAY_MS = 24 * 60 * 60 * 1_000;
const HOUR_MS = 60 * 60 * 1_000;

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true });
  }
});

function sumsFor(hash: string): string {
  return `${"0".repeat(64)}  yt-dlp\n${hash}  ${BINARY}\n`;
}

async function placed(body: Buffer = OLD): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "lmq-renew-"));
  folders.push(folder);
  const path = join(folder, BINARY);
  await writeFile(path, body, { mode: 0o755 });
  return path;
}

async function age(path: string, ms: number, now: number): Promise<void> {
  const at = new Date(now - ms);
  await utimes(path, at, at);
}

function download(options: {
  sums?: string;
  body?: Buffer;
  onCall?: (url: string) => void;
}): typeof fetch {
  return async (input) => {
    const url = String(input);
    options.onCall?.(url);
    if (url === `${RELEASE}SHA2-256SUMS`) {
      return new Response(options.sums ?? sumsFor(NEW_HASH), { status: 200 });
    }
    if (url === `${RELEASE}${BINARY}`) {
      return new Response(options.body ?? NEW, { status: 200 });
    }
    return new Response("missing", { status: 404 });
  };
}

function renewal(
  path: string,
  options: {
    fetch?: typeof fetch;
    now?: () => number;
    runs?: (path: string) => Promise<boolean>;
    print?: (text: string) => void;
    later?: (ms: number, run: () => void) => () => void;
  } = {},
): YtDlpRenewal {
  return new YtDlpRenewal({
    path,
    fetch: options.fetch ?? download({}),
    now: options.now ?? (() => Date.now()),
    runs: options.runs ?? (async () => true),
    print: options.print ?? (() => undefined),
    ...(options.later === undefined ? {} : { later: options.later }),
  });
}

test("the newest copy is not downloaded again", async () => {
  const path = await placed(OLD);
  const now = Date.now();
  await age(path, DAY_MS + 1_000, now);
  const urls: string[] = [];
  const copy = renewal(path, {
    now: () => now,
    fetch: download({
      sums: sumsFor(OLD_HASH),
      onCall: (url) => {
        urls.push(url);
      },
    }),
  });
  await copy.renewIfOld();
  expect(urls).toEqual([`${RELEASE}SHA2-256SUMS`]);
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
  expect((await stat(path)).mtimeMs).toBe(now);
  await copy.renewIfOld();
  expect(urls).toEqual([`${RELEASE}SHA2-256SUMS`]);
  const later = now + HOUR_MS + 1;
  await renewal(path, {
    now: () => later,
    fetch: download({
      sums: sumsFor(OLD_HASH),
      onCall: (url) => {
        urls.push(url);
      },
    }),
  }).renewIfOld();
  expect(urls).toEqual([`${RELEASE}SHA2-256SUMS`]);
});

test("a new copy replaces the old one only after it has run", async () => {
  const path = await placed(OLD);
  const now = Date.now();
  await age(path, DAY_MS + 1_000, now);
  let ran: string | null = null;
  const printed: string[] = [];
  const copy = renewal(path, {
    now: () => now,
    print: (text) => {
      printed.push(text);
    },
    runs: async (candidate) => {
      expect(Buffer.from(await readFile(path))).toEqual(OLD);
      expect(candidate).not.toBe(path);
      expect(Buffer.from(await readFile(candidate))).toEqual(NEW);
      ran = candidate;
      return true;
    },
  });
  await copy.renewIfOld();
  expect(ran).not.toBeNull();
  expect(Buffer.from(await readFile(path))).toEqual(NEW);
  expect(await readdir(join(path, ".."))).toEqual([BINARY]);
  expect(printed).toEqual(["Renewed yt-dlp."]);
});

test.each(["SHA2-256SUMS", BINARY])(
  "an http redirect for %s is refused before the request and keeps the old copy",
  async (file) => {
    const path = await placed();
    const now = Date.now();
    await age(path, DAY_MS + 1_000, now);
    const target = RELEASE + file;
    const mirror = "https://mirror.invalid/file";
    const unsafe = "http://127.0.0.1/file";
    const requests: string[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = String(input);
      requests.push(url);
      if (url === target || url === mirror) {
        const next = url === target ? mirror : unsafe;
        if (init?.redirect === "manual") return Response.redirect(next);
        return fetch(next, init);
      }
      return download({})(url === unsafe ? target : url);
    };
    await renewal(path, { fetch, now: () => now }).renewIfOld();
    expect(requests).toContain(mirror);
    expect(requests).not.toContain(unsafe);
    expect(await readFile(path)).toEqual(OLD);
    expect(await readdir(join(path, ".."))).toEqual([BINARY]);
  },
);

test("a wrong checksum keeps the old copy", async () => {
  const path = await placed(OLD);
  const now = Date.now();
  await age(path, DAY_MS + 1_000, now);
  const printed: string[] = [];
  const copy = renewal(path, {
    now: () => now,
    print: (text) => {
      printed.push(text);
    },
    fetch: download({ sums: sumsFor("a".repeat(64)), body: NEW }),
  });
  await copy.renewIfOld();
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
  expect(await readdir(join(path, ".."))).toEqual([BINARY]);
  expect(printed).toEqual(["Could not renew yt-dlp. Going on with the one that is here."]);
});

test("a copy that does not run keeps the old one", async () => {
  const path = await placed(OLD);
  const now = Date.now();
  await age(path, DAY_MS + 1_000, now);
  let ran = false;
  const copy = renewal(path, {
    now: () => now,
    runs: async (candidate) => {
      ran = true;
      expect(candidate).not.toBe(path);
      return false;
    },
  });
  await copy.renewIfOld();
  expect(ran).toBe(true);
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
  expect(await readdir(join(path, ".."))).toEqual([BINARY]);
});

test("a failed search renews and tries once more", async () => {
  const path = await placed(OLD);
  let tries = 0;
  const copy = renewal(path);
  const found = await copy.withRenewal(async () => {
    tries += 1;
    return tries === 1 ? null : ["song"];
  });
  expect(found).toEqual(["song"]);
  expect(tries).toBe(2);
  expect(Buffer.from(await readFile(path))).toEqual(NEW);
});

test("a failed mix renews and tries once more", async () => {
  const path = await placed(OLD);
  let tries = 0;
  const copy = renewal(path);
  const found = await copy.withRenewal(async () => {
    tries += 1;
    return tries === 1 ? null : ["mix"];
  });
  expect(found).toEqual(["mix"]);
  expect(tries).toBe(2);
  expect(Buffer.from(await readFile(path))).toEqual(NEW);
});

test("a failed search is tried once more with the old copy too", async () => {
  const path = await placed(OLD);
  let tries = 0;
  const copy = renewal(path, {
    fetch: download({ sums: sumsFor("a".repeat(64)), body: NEW }),
  });
  const found = await copy.withRenewal(async () => {
    tries += 1;
    expect(Buffer.from(await readFile(path))).toEqual(OLD);
    return tries === 1 ? null : ["song"];
  });
  expect(found).toEqual(["song"]);
  expect(tries).toBe(2);
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
});

test("a failed mix is tried once more with the old copy too", async () => {
  const path = await placed(OLD);
  let tries = 0;
  const copy = renewal(path, {
    fetch: download({ sums: sumsFor("a".repeat(64)), body: NEW }),
  });
  const found = await copy.withRenewal(async () => {
    tries += 1;
    expect(Buffer.from(await readFile(path))).toEqual(OLD);
    return tries === 1 ? null : ["mix"];
  });
  expect(found).toEqual(["mix"]);
  expect(tries).toBe(2);
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
});

test("a second failure within the hour does not ask for a new copy again", async () => {
  const path = await placed(OLD);
  let now = Date.now();
  let fetches = 0;
  const copy = renewal(path, {
    now: () => now,
    fetch: download({
      sums: sumsFor("a".repeat(64)),
      onCall: () => {
        fetches += 1;
      },
    }),
  });
  expect(await copy.withRenewal(async () => null)).toBeNull();
  const afterFirst = fetches;
  expect(afterFirst).toBeGreaterThan(0);
  now += HOUR_MS / 2;
  expect(await copy.withRenewal(async () => null)).toBeNull();
  expect(fetches).toBe(afterFirst);
});

test("a copy older than a day is renewed, a younger one is not", async () => {
  const now = Date.now();
  const young = await placed(OLD);
  await age(young, DAY_MS - 1_000, now);
  let youngCalls = 0;
  await renewal(young, {
    now: () => now,
    fetch: download({
      onCall: () => {
        youngCalls += 1;
      },
    }),
  }).renewIfOld();
  expect(youngCalls).toBe(0);
  expect(Buffer.from(await readFile(young))).toEqual(OLD);

  const old = await placed(OLD);
  await age(old, DAY_MS + 1_000, now);
  await renewal(old, { now: () => now }).renewIfOld();
  expect(Buffer.from(await readFile(old))).toEqual(NEW);
});

test("two failures at once renew once", async () => {
  const path = await placed(OLD);
  let fetches = 0;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const copy = renewal(path, {
    fetch: async (input, init) => {
      fetches += 1;
      await held;
      return download({
        onCall: () => undefined,
      })(input, init);
    },
  });
  const seen = { first: [] as Buffer[], second: [] as Buffer[] };
  const look = (which: "first" | "second") => async () => {
    const body = Buffer.from(await readFile(path));
    seen[which].push(body);
    return body.equals(NEW) ? [which] : null;
  };
  const first = copy.withRenewal(look("first"));
  const second = copy.withRenewal(look("second"));
  await until(() => fetches > 0);
  expect(fetches).toBe(1);
  release?.();
  expect(await Promise.all([first, second])).toEqual([["first"], ["second"]]);
  expect(seen.first.at(-1)).toEqual(NEW);
  expect(seen.second.at(-1)).toEqual(NEW);
  expect(fetches).toBe(2);
});

test("a failed search waits at most 10 seconds for the renewal, then tries again", async () => {
  const path = await placed(OLD);
  const clock = new Clock();
  let fetches = 0;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const copy = renewal(path, {
    now: clock.now,
    later: clock.later,
    fetch: async (input, init) => {
      fetches += 1;
      await held;
      return download({})(input, init);
    },
  });
  let tries = 0;
  const pending = copy.withRenewal(async () => {
    tries += 1;
    return tries === 1 ? null : ["song"];
  });
  await until(() => fetches > 0 && clock.nextIn === 10_000);
  expect(tries).toBe(1);
  clock.advance(10_000);
  expect(await pending).toEqual(["song"]);
  expect(tries).toBe(2);
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
  release?.();
  await until(() => fetches >= 2);
  await until(() => Buffer.from(readFileSync(path)).equals(NEW));
});

test("a second mix is looked for while the renewal still runs", async () => {
  const path = await placed(OLD);
  const clock = new Clock();
  let fetches = 0;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const copy = renewal(path, {
    now: clock.now,
    later: clock.later,
    fetch: async (input, init) => {
      fetches += 1;
      await held;
      return download({})(input, init);
    },
  });
  const mixes = new NewestOnly();
  let firstDone = false;
  let secondLooked = false;
  mixes.run(async () => {
    await copy.withRenewal(async () => null);
    firstDone = true;
  });
  await until(() => fetches > 0 && clock.nextIn === 10_000);
  mixes.run(async () => {
    secondLooked = true;
  });
  expect(secondLooked).toBe(false);
  clock.advance(10_000);
  await until(() => firstDone && secondLooked);
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
  release?.();
  await until(() => Buffer.from(readFileSync(path)).equals(NEW));
});

test("a cleanup failure still tries the search once more", async () => {
  const path = await placed(OLD);
  await mkdir(beside(path));
  let tries = 0;
  const copy = renewal(path, {
    fetch: async () => {
      throw new Error("offline");
    },
  });
  const found = await copy.withRenewal(async () => {
    tries += 1;
    return tries === 1 ? null : ["song"];
  });
  expect(found).toEqual(["song"]);
  expect(tries).toBe(2);
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
});

test("a cleanup failure does not reject the daily check", async () => {
  const path = await placed(OLD);
  const now = Date.now();
  await age(path, DAY_MS + 1_000, now);
  await mkdir(beside(path));
  const copy = renewal(path, {
    now: () => now,
    fetch: async () => {
      throw new Error("offline");
    },
  });
  await expect(copy.renewIfOld()).resolves.toBeUndefined();
  expect(Buffer.from(await readFile(path))).toEqual(OLD);
});

test("a leftover unfinished copy is replaced by the next download", async () => {
  const path = await placed(OLD);
  const now = Date.now();
  await age(path, DAY_MS + 1_000, now);
  await writeFile(`${path}.part`, "leftover");
  await renewal(path, { now: () => now }).renewIfOld();
  expect(Buffer.from(await readFile(path))).toEqual(NEW);
  expect(await readdir(join(path, ".."))).toEqual([BINARY]);
});
