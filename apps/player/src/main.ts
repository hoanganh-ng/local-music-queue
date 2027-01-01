import { homedir } from "node:os";
import { join } from "node:path";
import { AskedSong } from "./asked-song.ts";
import type { CloudState } from "./cloud-connection.ts";
import { connectCloud, renewEveryHour } from "./connect-cloud.ts";
import { loadSecret } from "./identity.ts";
import { DEFAULT_LIMITS, type PlayerLimits, Session } from "./session.ts";
import { startSoundServer } from "./sound-server.ts";
import type { SoundEvent } from "./speaker.ts";
import { runProgram } from "./yt-dlp.ts";
import { installYtDlp } from "./yt-dlp-install.ts";
import { YtDlpRenewal } from "./yt-dlp-renewal.ts";

export const DEFAULT_ADDRESS = "https://music-queue.somestuffs.workers.dev";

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
    name?: "local-music-queue" | "local-music-queue-dev";
    output?: string | null;
  } = {},
): Promise<{
  stop(): Promise<void>;
  browserPid(): number | null;
  pageAddress(): string | null;
}> {
  const { home, print, finish, limits, folder, address, browser } = startOptions(options);
  const secret = await loadSecret(folder);
  const { ytDlp, renewal } = await readyYtDlp(folder, print);
  let stopRenewal: (() => void) | undefined;
  let hear: (event: SoundEvent) => void = () => undefined;
  const server = await startSoundServer((event) => hear(event));
  let cloud: CloudState = { type: "connecting" };
  const tell = stateTeller(server, () => cloud, options.onState);
  const session = openSession({
    home,
    print,
    finish,
    limits,
    browser,
    name: options.name ?? "local-music-queue",
    output: options.output ?? null,
    systemctl: options.systemctl,
    proc: options.proc,
    server,
    tell,
    onEnding: () => options.onState?.({ isReady: false, cloud }),
    onPageReady: (session) => {
      const connected = connectWhenReady({
        address,
        secret,
        server,
        ytDlp,
        renewal,
        print,
        session,
        folder,
        tell: (state) => {
          cloud = state;
          tell();
        },
      });
      hear = connected.hear;
      stopRenewal = connected.stopRenewal;
    },
  });
  tell();
  void session.open();
  return {
    stop: async () => {
      stopRenewal?.();
      await session.stop();
    },
    browserPid: () => session.browserPid(),
    pageAddress: () => server.address,
  };
}

function stateTeller(
  server: Awaited<ReturnType<typeof startSoundServer>>,
  cloud: () => CloudState,
  onState: ((state: PlayerState) => void) | undefined,
): () => void {
  let told: PlayerState | null = null;
  return () => {
    const pageReady = server.page().isReady;
    const state: PlayerState = {
      isReady: pageReady && (cloud().type === "pairing" || cloud().type === "paired"),
      cloud: cloud(),
    };
    if (told !== null && JSON.stringify(told) === JSON.stringify(state)) return;
    told = state;
    onState?.(state);
  };
}

function startOptions(options: {
  home?: string;
  address?: string;
  browser?: string;
  print?: (text: string) => void;
  exit?: (code: number) => void;
  limits?: Partial<PlayerLimits>;
  name?: "local-music-queue" | "local-music-queue-dev";
}): {
  home: string;
  print: (text: string) => void;
  finish: (code: number) => void;
  limits: PlayerLimits;
  folder: string;
  address: string;
  browser: string | undefined;
} {
  const home = options.home ?? homedir();
  const name = options.name ?? "local-music-queue";
  return {
    home,
    print: options.print ?? ((text) => console.log(text)),
    finish: options.exit ?? ((code) => process.exit(code)),
    limits: { ...DEFAULT_LIMITS, ...options.limits },
    folder: join(home, ".local/share", name),
    address: options.address || process.env.MUSIC_QUEUE_ADDRESS || DEFAULT_ADDRESS,
    browser: options.browser || process.env.MUSIC_QUEUE_BROWSER,
  };
}

function connectWhenReady(deps: {
  address: string;
  secret: string;
  server: Awaited<ReturnType<typeof startSoundServer>>;
  ytDlp: string;
  renewal: YtDlpRenewal;
  print: (text: string) => void;
  session: Session;
  folder: string;
  tell: (state: CloudState) => void;
}): { hear: (event: SoundEvent) => void; stopRenewal: () => void } {
  let stopRenewal: (() => void) | undefined;
  let started = false;
  const player = connectCloud({
    address: deps.address,
    secret: deps.secret,
    server: deps.server,
    ytDlp: deps.ytDlp,
    renewal: deps.renewal,
    print: deps.print,
    session: deps.session,
    asked: new AskedSong(deps.folder),
    onState: (state) => {
      deps.tell(state);
      if (started) return;
      if (state.type !== "pairing" && state.type !== "paired") return;
      started = true;
      stopRenewal = renewEveryHour(deps.renewal);
    },
  });
  return {
    hear: (event) => player.hear(event),
    stopRenewal: () => stopRenewal?.(),
  };
}

function openSession(deps: {
  home: string;
  print: (text: string) => void;
  finish: (code: number) => void;
  limits: PlayerLimits;
  browser: string | undefined;
  name: string;
  output: string | null;
  systemctl: string | undefined;
  proc: string | undefined;
  server: Awaited<ReturnType<typeof startSoundServer>>;
  tell: () => void;
  onEnding: () => void;
  onPageReady: (session: Session) => void;
}): Session {
  const session = new Session({
    home: deps.home,
    print: deps.print,
    finish: deps.finish,
    limits: deps.limits,
    browser: deps.browser,
    name: deps.name,
    output: deps.output,
    address: deps.server.address,
    systemctl: deps.systemctl,
    proc: deps.proc,
    server: deps.server,
    onPage: () => deps.tell(),
    onEnding: deps.onEnding,
    onPageReady: () => deps.onPageReady(session),
  });
  return session;
}

async function readyYtDlp(
  folder: string,
  print: (text: string) => void,
): Promise<{ ytDlp: string; renewal: YtDlpRenewal }> {
  const ytDlp = await installYtDlp(folder, fetch);
  const renewal = new YtDlpRenewal({
    path: ytDlp,
    fetch,
    now: () => Date.now(),
    // yt-dlp unpacks itself the first time, so the first --version needs longer.
    runs: async (path) => (await runProgram(path, 30_000)(["--version"])).code === 0,
    print,
  });
  return { ytDlp, renewal };
}
