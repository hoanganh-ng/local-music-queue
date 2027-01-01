import { mkdir } from "node:fs/promises";
import {
  chooseProfile,
  endBrowser,
  findBrowser,
  hasExited,
  type OpenedBrowser,
  openWhenProfileFree,
  startScreen,
} from "./browser.ts";
import type { PlayerHandle } from "./cloud-connection.ts";
import type { startSoundServer } from "./sound-server.ts";
import { CannotRun, STOP_CODES } from "./stop-reasons.ts";

const PAGE_CHECK_MS = 100;
export const DEFAULT_LIMITS = {
  profileMs: 30_000,
  pageMs: 30_000,
  earlyExitMs: 5_000,
  retryForMs: 15_000,
  closeMs: 5_000,
  holderMs: 5_000,
};

export type PlayerLimits = typeof DEFAULT_LIMITS;

export type SessionOptions = {
  home: string;
  print: (text: string) => void;
  finish: (code: number) => void;
  limits: PlayerLimits;
  browser: string | undefined;
  address: string;
  name: string;
  output: string | null;
  systemctl?: string | undefined;
  proc?: string | undefined;
  server: Awaited<ReturnType<typeof startSoundServer>>;
  onPageReady: () => void;
  onPage?: (isReady: boolean) => void;
  onEnding?: () => void;
};

export class Session {
  readonly #options: SessionOptions;
  #player: PlayerHandle | null = null;
  #browser: OpenedBrowser | null = null;
  #profile: string | null = null;
  #ending: Promise<void> | null = null;
  #askedCloud = false;
  #notReadySince: number | null = null;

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
      const message = error instanceof Error ? error.message : "The browser could not start.";
      const code = error instanceof CannotRun ? STOP_CODES[error.reason] : 1;
      await this.fail(message, code);
    }
  }

  async fail(message: string, code = 1): Promise<void> {
    if (this.#ending !== null) return;
    this.#options.print(message);
    await this.stop();
    this.#options.finish(code);
  }

  stop(): Promise<void> {
    this.#ending ??= this.#end();
    return this.#ending;
  }

  async #openBrowser(): Promise<void> {
    const found = findBrowser(this.#options.browser, process.env.PATH ?? "");
    if (found === null) {
      throw new CannotRun(
        "No usable browser was found. Install Brave, or set MUSIC_QUEUE_BROWSER.",
        "no-browser",
      );
    }
    const profile = chooseProfile(found.isSnap, this.#options.home, this.#options.name);
    this.#profile = profile;
    await mkdir(profile, { recursive: true, mode: 0o700 });
    if (this.#ending !== null) return;
    const { child } = await openWhenProfileFree({
      program: found.program,
      profile,
      address: this.#options.address,
      output: this.#options.output,
      openScreen: () => startScreen(),
      ...this.#options.limits,
      systemctl: this.#options.systemctl,
      proc: this.#options.proc,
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
    // performance.now() stands still while the machine sleeps, so sleep is not silence.
    const started = performance.now();
    while (this.#ending === null) {
      const page = this.#options.server.page();
      const aliveAt = page.aliveAt ?? started;
      const now = performance.now();
      if (now - aliveAt >= this.#options.limits.pageMs) {
        throw new Error("The player's page in the browser stopped answering.");
      }
      if (page.isReady) this.#notReadySince = null;
      else this.#notReadySince ??= now;
      // After the cloud has been asked, an unready page is silence even while it stays alive.
      if (
        this.#askedCloud &&
        this.#notReadySince !== null &&
        now - this.#notReadySince >= this.#options.limits.pageMs
      ) {
        throw new Error("The player's page in the browser stopped answering.");
      }
      // Every look, so a recovery between two looks is not missed.
      this.#options.onPage?.(page.isReady);
      this.#noteReady(page.isReady);
      await new Promise((resolve) => setTimeout(resolve, PAGE_CHECK_MS));
    }
  }

  #noteReady(isReady: boolean): void {
    if (!isReady || this.#askedCloud || this.#ending !== null) return;
    this.#askedCloud = true;
    this.#options.onPageReady();
  }

  async #end(): Promise<void> {
    this.#options.onEnding?.();
    this.#player?.stop();
    const { server, limits } = this.#options;
    if (this.#browser !== null && this.#profile !== null) {
      await endBrowser(
        this.#browser,
        () => server.closePage(),
        limits.closeMs,
        this.#profile,
        limits.holderMs,
        this.#options.systemctl,
        this.#options.proc,
      );
    }
    this.#browser = null;
    server.close();
  }
}
