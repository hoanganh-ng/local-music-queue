import { realpathSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  chooseProfile,
  endBrowser,
  findBrowser,
  hasExited,
  type OpenedBrowser,
  openWhenProfileFree,
  startScreen,
} from "./browser.ts";
import { connect, type PlayerHandle } from "./cloud-connection.ts";
import { loadSecret } from "./identity.ts";
import { startSoundServer } from "./sound-server.ts";
import type { SoundEvent } from "./speaker.ts";
import { findMix, lookUpVideo, runProgram, searchVideos } from "./yt-dlp.ts";
import { installYtDlp } from "./yt-dlp-install.ts";

const DEFAULT_ADDRESS = "https://music-queue.somestuffs.workers.dev";
const PAGE_CHECK_MS = 100;
const DEFAULT_LIMITS = {
  profileMs: 30_000,
  pageMs: 30_000,
  earlyExitMs: 5_000,
  retryForMs: 15_000,
  closeMs: 5_000,
};

export type PlayerLimits = typeof DEFAULT_LIMITS;

export async function startPlayer(
  options: {
    home?: string;
    address?: string;
    browser?: string;
    print?: (text: string) => void;
    exit?: (code: number) => void;
    limits?: Partial<PlayerLimits>;
  } = {},
): Promise<{
  stop(): Promise<void>;
  browserPid(): number | null;
  pageAddress(): string | null;
}> {
  const home = options.home ?? homedir();
  const print = options.print ?? ((text) => console.log(text));
  const finish = options.exit ?? ((code) => process.exit(code));
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const folder = join(home, ".local/share/local-music-queue");
  const secret = await loadSecret(folder);
  const ytDlp = await installYtDlp(folder, fetch);
  let hear: (event: SoundEvent) => void = () => undefined;
  const server = await startSoundServer((event) => hear(event));
  const session = new Session({
    home,
    print,
    finish,
    limits,
    browser: options.browser || process.env.MUSIC_QUEUE_BROWSER,
    address: server.address,
    server,
  });
  const player = connect({
    address: options.address || process.env.MUSIC_QUEUE_ADDRESS || DEFAULT_ADDRESS,
    secret,
    sound: server.sound,
    lookUp: (videoId) => lookUpVideo(runProgram(ytDlp), videoId),
    search: (text) => searchVideos(runProgram(ytDlp), text),
    findMix: (seed) => findMix(runProgram(ytDlp), seed),
    now: () => Date.now(),
    later: (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    random: () => Math.random(),
    print,
    exit: (message) => {
      void session.fail(message);
    },
    onReady: () => {
      void session.open();
    },
  });
  hear = (event) => player.hear(event);
  session.attach(player);
  return {
    stop: () => session.stop(),
    browserPid: () => session.browserPid(),
    pageAddress: () => server.address,
  };
}

type SessionOptions = {
  home: string;
  print: (text: string) => void;
  finish: (code: number) => void;
  limits: PlayerLimits;
  browser: string | undefined;
  address: string;
  server: Awaited<ReturnType<typeof startSoundServer>>;
};

class Session {
  readonly #options: SessionOptions;
  #player: PlayerHandle | null = null;
  #browser: OpenedBrowser | null = null;
  #ending: Promise<void> | null = null;

  constructor(options: SessionOptions) {
    this.#options = options;
  }

  attach(player: PlayerHandle): void {
    this.#player = player;
  }

  browserPid(): number | null {
    return this.#browser?.child.pid ?? null;
  }

  async open(): Promise<void> {
    try {
      await this.#openBrowser();
      await this.#watchPage();
    } catch (error) {
      await this.fail(error instanceof Error ? error.message : "The browser could not start.");
    }
  }

  async fail(message: string): Promise<void> {
    if (this.#ending !== null) return;
    this.#options.print(message);
    await this.stop();
    this.#options.finish(1);
  }

  stop(): Promise<void> {
    this.#ending ??= this.#end();
    return this.#ending;
  }

  async #openBrowser(): Promise<void> {
    const found = findBrowser(this.#options.browser, process.env.PATH ?? "");
    if (found === null) {
      throw new Error("No usable browser was found. Install Brave, or set MUSIC_QUEUE_BROWSER.");
    }
    const profile = chooseProfile(found.isSnap, this.#options.home);
    await mkdir(profile, { recursive: true, mode: 0o700 });
    if (this.#ending !== null) return;
    const { child } = await openWhenProfileFree({
      program: found.program,
      profile,
      address: this.#options.address,
      openScreen: () => startScreen(),
      ...this.#options.limits,
      onOpen: (opened) => {
        this.#browser = opened;
      },
      isEnding: () => this.#ending !== null,
    });
    const stopped = () => void this.fail("The browser stopped.");
    if (hasExited(child)) stopped();
    else child.once("exit", stopped);
  }

  /** The browser can go on running after its page has crashed or been closed. */
  async #watchPage(): Promise<void> {
    let lastOpen = Date.now();
    while (this.#ending === null) {
      if (this.#options.server.isPageOpen()) lastOpen = Date.now();
      else if (Date.now() - lastOpen >= this.#options.limits.pageMs) {
        throw new Error("The player's page in the browser is not connected.");
      }
      await new Promise((resolve) => setTimeout(resolve, PAGE_CHECK_MS));
    }
  }

  async #end(): Promise<void> {
    this.#player?.stop();
    const { server, limits } = this.#options;
    if (this.#browser !== null) {
      await endBrowser(this.#browser, () => server.closePage(), limits.closeMs);
    }
    this.#browser = null;
    server.close();
  }
}

function isMain(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    const player = await startPlayer();
    const halt = () => {
      void player.stop().then(() => process.exit(0));
    };
    process.on("SIGINT", halt);
    process.on("SIGTERM", halt);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "The player could not start.");
    process.exit(1);
  }
}
