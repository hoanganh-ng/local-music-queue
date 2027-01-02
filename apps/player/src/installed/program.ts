import { readFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { DEFAULT_ADDRESS, startPlayer } from "../main.ts";
import { parseVersion } from "../version.ts";
import { runProgram } from "../yt-dlp.ts";
import { command, type Inputs } from "./command.ts";
import { systemdService } from "./service.ts";

const RELEASES = "https://github.com/hoanganh-ng/local-music-queue/releases";

async function ask(question: string) {
  if (!process.stdin.isTTY) return null;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    process.stdout.write(`${question} `);
    for await (const answer of terminal) return answer;
    return null;
  } finally {
    terminal.close();
  }
}

async function open(): Promise<Inputs> {
  const env = process.env;
  const home = homedir();
  if (!isAbsolute(home) || resolve(home) === "/") throw new Error("Expected a home folder.");
  const source = import.meta.dirname;
  const version = parseVersion((await readFile(join(source, "version"), "utf8")).trim());
  if (!version) throw new Error("Invalid version.");
  const systemctl = runProgram("systemctl");
  const stop = new AbortController();
  if (process.argv[2] === "run") {
    process.on("SIGTERM", () => stop.abort());
    process.on("SIGINT", () => stop.abort());
  }
  return {
    home,
    source,
    version,
    systemctl,
    ask,
    fetch,
    startPlayer,
    proc: "/proc",
    runtime: env.XDG_RUNTIME_DIR || `/run/user/${uid}`,
    user: userInfo().username,
    path: env.PATH ?? "",
    address: new URL(env.MUSIC_QUEUE_ADDRESS || DEFAULT_ADDRESS).origin,
    base: env.MUSIC_QUEUE_RELEASES || RELEASES,
    arch: process.arch,
    service: systemdService(systemctl),
    loginctl: runProgram("loginctl"),
    pwDump: runProgram("pw-dump"),
    tar: runProgram("tar"),
    signal: stop.signal,
    now: () => performance.now(),
    sleep,
    later: (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
  };
}

const uid = process.getuid?.() ?? 0;
process.exit(await command(process.argv.slice(2), uid, (text) => console.log(text), open));
