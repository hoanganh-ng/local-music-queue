import { useLayoutEffect, useMemo, useState } from "preact/hooks";
import { type Api, createApi } from "./api.ts";
import type { Environment } from "./environment.ts";
import { rememberedRooms } from "./remembered-rooms.ts";
import { wordsFor } from "./wording.ts";

const secondTryMs = 3000;

export type Speaker =
  // "looking" has not been found waiting yet. "offline" has been asked about often enough.
  | { readonly status: "unpaired" | "looking" | "ready" | "offline" }
  | { readonly status: "open"; readonly room: string; readonly code: string };

export type Account =
  | { readonly phase: "loading" | "signed-out" | "unknown" }
  | { readonly phase: "signed-in"; readonly name: string; readonly speaker: Speaker };

export type HomeState = {
  readonly account: Account;
  readonly isBusy: boolean; // a button's request is on its way
  readonly notice: string | null; // what has just been done
  readonly problem: string | null; // why something has not
  readonly pairingError: string | null;
};

type SpeakerAnswer = Extract<Awaited<ReturnType<Api["speaker"]>>, { ok: true }>["value"];

/** `absent` is what to make of a paired speaker that is not there. */
function speakerFrom(answer: SpeakerAnswer, absent: "looking" | "offline"): Speaker {
  if (!answer.isPaired) return { status: "unpaired" };
  if (answer.room !== null) return { status: "open", room: answer.room.id, code: answer.room.code };
  return { status: answer.isWaiting ? "ready" : absent };
}

/** One stay on the Home page: who is here, and what the cloud says about their speaker. */
export class HomeVisit {
  readonly #environment: Environment;
  readonly #api: Api;
  readonly #open: (target: { room: string }) => void;
  readonly #listeners = new Set<() => void>();
  #state: HomeState = {
    account: { phase: "loading" },
    isBusy: false,
    notice: null,
    problem: null,
    pairingError: null,
  };
  // Raised whenever earlier answers must no longer count.
  #generation = 0;
  #isAsking = false;
  #cancelSecondTry: (() => void) | null = null;

  constructor(environment: Environment, open: (target: { room: string }) => void) {
    this.#environment = environment;
    this.#api = createApi(environment.fetch);
    this.#open = open;
  }

  get state(): HomeState {
    return this.#state;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Answers what leaving the page takes. */
  begin(): () => void {
    const wake = () => {
      if (document.visibilityState === "visible") void this.#comeBack();
    };
    document.addEventListener("visibilitychange", wake);
    const stopListening = this.#environment.channel.onSignedOut(() => {
      rememberedRooms(this.#environment.storage).clear();
      this.#signedOut();
    });
    void this.load();
    return () => {
      document.removeEventListener("visibilitychange", wake);
      stopListening();
      this.#dropAnswers();
    };
  }

  async load(): Promise<void> {
    if (this.#isAsking) return;
    this.#isAsking = true;
    this.#set({ problem: null });
    const generation = this.#generation;
    const me = await this.#api.me();
    const speaker = me.ok ? await this.#api.speaker() : me;
    if (generation !== this.#generation) return;
    this.#isAsking = false;
    if (me.ok && speaker.ok) {
      const found = speakerFrom(speaker.value, "looking");
      this.#set({ account: { phase: "signed-in", name: me.value.name, speaker: found } });
      if (found.status === "looking") this.#trySoon();
      return;
    }
    const reason = speaker.ok ? "try-again" : speaker.reason;
    if (reason === "signed-out") this.#signedOut();
    else this.#set({ account: { phase: "unknown" }, problem: wordsFor(reason) });
  }

  /** Asks once about the speaker. What is shown stays until the answer is here. */
  async check(): Promise<void> {
    if (this.#isAsking || this.#state.account.phase !== "signed-in") return;
    this.#isAsking = true;
    const generation = this.#generation;
    const reply = await this.#api.speaker();
    if (generation !== this.#generation) return;
    this.#isAsking = false;
    if (reply.ok) {
      this.#show(speakerFrom(reply.value, "offline"));
      this.#set({ problem: null });
    } else if (reply.reason === "signed-out") this.#signedOut();
    else this.#set({ problem: wordsFor(reply.reason) });
  }

  async pair(code: string): Promise<void> {
    if (this.#state.isBusy) return;
    this.#set({ isBusy: true, notice: null, problem: null, pairingError: null });
    const generation = this.#generation;
    const reply = await this.#api.pair(code);
    const speaker = await this.#api.speaker();
    if (generation !== this.#generation) return;
    // The answer to an earlier try may have been lost after it had paired the player.
    if (!reply.ok && !(speaker.ok && speaker.value.isPaired)) {
      if (reply.reason === "signed-out") this.#signedOut();
      else this.#set({ isBusy: false, pairingError: wordsFor(reply.reason) });
      return;
    }
    if (!speaker.ok && speaker.reason === "signed-out") return this.#signedOut();
    // A player that has just been paired may need a moment to be back.
    const found: Speaker = speaker.ok
      ? speakerFrom(speaker.value, "looking")
      : { status: "looking" };
    this.#show(found);
    const problem = speaker.ok ? null : wordsFor(speaker.reason);
    this.#set({ isBusy: false, notice: "Player paired.", problem });
    if (speaker.ok && found.status === "looking") this.#trySoon();
  }

  async start(): Promise<void> {
    if (this.#state.isBusy) return;
    this.#set({ isBusy: true, notice: null, problem: null });
    const generation = this.#generation;
    const reply = await this.#api.start();
    if (generation !== this.#generation) return;
    this.#set({ isBusy: false });
    if (reply.ok) this.#open({ room: reply.value.room });
    else if (reply.reason === "signed-out") this.#signedOut();
    else if (reply.reason === "player-offline") {
      // A check still on its way is older than this and must not undo it.
      this.#dropAnswers();
      this.#show({ status: "offline" });
    } else this.#set({ problem: wordsFor(reply.reason) });
  }

  async signOut(): Promise<void> {
    this.#dropAnswers();
    // Busy, so that no room is started on the way out.
    this.#set({ isBusy: true, notice: null, problem: null });
    // The other tabs stop first, so that none acts for a person who has left.
    this.#environment.channel.announceSignOut();
    rememberedRooms(this.#environment.storage).clear();
    const generation = this.#generation;
    const reply = await this.#api.signOut();
    if (generation !== this.#generation) return;
    if (reply.ok || reply.reason === "signed-out") this.#signedOut();
    else this.#set({ isBusy: false, problem: wordsFor(reply.reason) });
  }

  async #comeBack(): Promise<void> {
    const { account } = this.#state;
    if (account.phase !== "signed-in" || this.#cancelSecondTry !== null) return;
    const { status } = account.speaker;
    if (status !== "unpaired" && status !== "open") await this.check();
  }

  #trySoon(): void {
    this.#cancelSecondTry = this.#environment.later(secondTryMs, () => {
      this.#cancelSecondTry = null;
      void this.check();
    });
  }

  #show(speaker: Speaker): void {
    const { account } = this.#state;
    if (account.phase === "signed-in") this.#set({ account: { ...account, speaker } });
  }

  #signedOut(): void {
    this.#dropAnswers();
    const account: Account = { phase: "signed-out" };
    this.#set({ account, isBusy: false, notice: null, problem: null, pairingError: null });
  }

  #dropAnswers(): void {
    this.#generation += 1;
    this.#isAsking = false;
    this.#cancelSecondTry?.();
    this.#cancelSecondTry = null;
  }

  #set(changes: Partial<HomeState>): void {
    this.#state = { ...this.#state, ...changes };
    for (const listener of this.#listeners) listener();
  }
}

/** Keeps one visit for as long as Home is shown, and draws again when it changes. */
export function useHome(environment: Environment, open: (target: { room: string }) => void) {
  const visit = useMemo(() => new HomeVisit(environment, open), [environment]);
  const [, setChanges] = useState(0);
  useLayoutEffect(() => {
    const stopFollowing = visit.onChange(() => setChanges((count) => count + 1));
    const leave = visit.begin();
    return () => {
      stopFollowing();
      leave();
    };
  }, [visit]);
  return visit;
}
