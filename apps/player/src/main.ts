import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AskedSong } from "./asked-song.ts";
import { type CloudState, connect, type PlayerHandle } from "./cloud-connection.ts";
import { loadSecret } from "./identity.ts";
import { DEFAULT_LIMITS, type PlayerLimits, Session } from "./session.ts";
import { startSoundServer } from "./sound-server.ts";
import type { SoundEvent } from "./speaker.ts";
import { STOP_CODES } from "./stop-reasons.ts";
import { findMix, lookUpVideo, runProgram, searchVideos } from "./yt-dlp.ts";
import { installYtDlp } from "./yt-dlp-install.ts";

const DEFAULT_ADDRESS = "https://music-queue.somestuffs.workers.dev";

export type { PlayerLimits };
export type PlayerState = { readonly isReady: boolean; readonly cloud: CloudState };

export async function startPlayer(
  options: {
    home?: string;
    address?: string;
    browser?: string;
    print?: (text: string) => void;
    exit?: (code: number) => void;
    limits?: Partial<PlayerLimits>;
    systemctl?: string;
    proc?: string;
    onState?: (state: PlayerState) => void;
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
  let cloud: CloudState = { type: "connecting" };
  let told: PlayerState | null = null;
  const tell = () => {
    const pageReady = server.page().isReady;
    const state: PlayerState = {
      isReady: pageReady && (cloud.type === "pairing" || cloud.type === "paired"),
      cloud,
    };
    if (told !== null && JSON.stringify(told) === JSON.stringify(state)) return;
    told = state;
    options.onState?.(state);
  };
  const session = new Session({
    home,
    print,
    finish,
    limits,
    browser: options.browser || process.env.MUSIC_QUEUE_BROWSER,
    address: server.address,
    systemctl: options.systemctl,
    proc: options.proc,
    server,
    onPage: () => tell(),
    onEnding: () => options.onState?.({ isReady: false, cloud }),
    onPageReady: () => {
      const player = connectCloud({
        address: options.address || process.env.MUSIC_QUEUE_ADDRESS || DEFAULT_ADDRESS,
        secret,
        server,
        ytDlp,
        print,
        session,
        asked: new AskedSong(folder),
        onState: (state) => {
          cloud = state;
          tell();
        },
      });
      hear = (event) => player.hear(event);
    },
  });
  tell();
  void session.open();
  return {
    stop: () => session.stop(),
    browserPid: () => session.browserPid(),
    pageAddress: () => server.address,
  };
}

function connectCloud(deps: {
  address: string;
  secret: string;
  server: Awaited<ReturnType<typeof startSoundServer>>;
  ytDlp: string;
  print: (text: string) => void;
  session: Session;
  asked: AskedSong;
  onState: (state: CloudState) => void;
}): PlayerHandle {
  const player = connect({
    address: deps.address,
    secret: deps.secret,
    sound: deps.server.sound,
    asked: deps.asked,
    lookUp: (videoId) => lookUpVideo(runProgram(deps.ytDlp), videoId),
    search: (text) => searchVideos(runProgram(deps.ytDlp), text),
    findMix: (seed) => findMix(runProgram(deps.ytDlp), seed),
    now: () => Date.now(),
    later: (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    random: () => Math.random(),
    print: deps.print,
    exit: (message, reason) => {
      void deps.session.fail(message, STOP_CODES[reason]);
    },
    onState: deps.onState,
  });
  deps.session.attach(player);
  return player;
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
