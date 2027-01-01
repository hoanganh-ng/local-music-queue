import type { Api } from "./api.ts";
import { rememberedRooms } from "./remembered-rooms.ts";
import { type Speaker, speakerFrom } from "./speaker.ts";
import type { HomeState } from "./use-home.ts";
import { wordsFor } from "./wording.ts";

/** The pairing and open room a person saw when asked, which is all they agreed to end. */
export type Seen = { readonly pairing: string; readonly room: string | null };

export type Question = {
  readonly kind: "replace" | "unpair";
  readonly seen: Seen;
  readonly error: string | null;
};

/** What a change needs from the visit to Home that it is part of. */
export type Stay = {
  readonly api: Api;
  readonly storage: Storage;
  state(): HomeState;
  set(changes: Partial<HomeState>): void;
  /** Answers false once what is asked now should no longer count. */
  hold(): () => boolean;
  /** Takes what the cloud says now, as the last word over anything still on its way. */
  arrive(speaker: Speaker | null, pairing: string | null, changes: Partial<HomeState>): void;
  signedOut(): void;
};

type Found = Awaited<ReturnType<Api["speaker"]>>;

/** Moving to another speaker, or unpairing the one there is. Both are asked about first. */
export class SpeakerChange {
  readonly #stay: Stay;

  constructor(stay: Stay) {
    this.#stay = stay;
  }

  ask(kind: Question["kind"]): void {
    const { account, isBusy } = this.#stay.state();
    if (isBusy || account.phase !== "signed-in" || account.speaker.status === "unpaired") return;
    if (account.pairing === null) return;
    const room = account.speaker.status === "open" ? account.speaker.room : null;
    const question = { kind, seen: { pairing: account.pairing, room }, error: null };
    // Old words go, so that the same ones are heard again if they come back.
    this.#stay.set({ question, notice: null, problem: null });
  }

  /** Also told when Escape has closed the dialog, which nothing here can hold back. */
  cancel(): void {
    if (this.#stay.state().question !== null) this.#stay.set({ question: null });
  }

  /** On to the code of the new speaker. Nothing is sent before it. */
  goOn(): void {
    const { question } = this.#stay.state();
    if (question === null) return;
    this.#stay.set({ question: null, moving: question.seen, pairingError: null });
  }

  keep(): void {
    if (this.#stay.state().isBusy) return;
    this.#stay.set({ moving: null, pairingError: null, problem: null });
  }

  async replace(code: string): Promise<void> {
    const { moving: seen, isBusy } = this.#stay.state();
    if (seen === null || isBusy) return;
    this.#stay.set({ isBusy: true, notice: null, problem: null, pairingError: null });
    const isCurrent = this.#stay.hold();
    const reply = await this.#stay.api.replace({ code, ...seen });
    const found = await this.#stay.api.speaker();
    if (!isCurrent()) return;
    if (isSignedOut(reply) || isSignedOut(found)) return this.#stay.signedOut();
    // Only a lost answer is looked up. With no pairing at all, the new speaker is not there.
    const now = found.ok ? (found.value.pairing ?? null) : seen.pairing;
    const isLostButDone = lost(reply) && now !== null && now !== seen.pairing;
    if (reply.ok || isLostButDone) return this.#done(seen, found, "replace");
    if (reply.reason === "stale-confirmation") return this.#stale(seen, found, reply.reason);
    // The room may have ended although the code was refused, so what is there now is shown.
    this.#forgetEnded(seen, found);
    const changes = { isBusy: false, pairingError: wordsFor(reply.reason) };
    this.#take(found, changes);
  }

  async unpair(): Promise<void> {
    const { question, isBusy } = this.#stay.state();
    if (question === null || isBusy) return;
    const { seen } = question;
    this.#stay.set({ isBusy: true, question: { ...question, error: null } });
    const isCurrent = this.#stay.hold();
    const reply = await this.#stay.api.unpair(seen);
    const found = await this.#stay.api.speaker();
    if (!isCurrent()) return;
    if (isSignedOut(reply) || isSignedOut(found)) return this.#stay.signedOut();
    // Another pairing, or none, can only mean that the old one is gone.
    const isLostButDone = lost(reply) && found.ok && (found.value.pairing ?? null) !== seen.pairing;
    if (reply.ok || isLostButDone) return this.#done(seen, found, "unpair");
    if (reply.reason === "stale-confirmation") return this.#stale(seen, found, reply.reason);
    this.#unpairFailed(wordsFor(reply.reason));
  }

  /** Why is said in the question, or on the page if Escape has closed it meanwhile. */
  #unpairFailed(error: string): void {
    const { question } = this.#stay.state();
    if (question === null) this.#stay.set({ isBusy: false, problem: error });
    else this.#stay.set({ isBusy: false, question: { ...question, error } });
  }

  #done(seen: Seen, found: Found, kind: Question["kind"]): void {
    if (seen.room !== null) rememberedRooms(this.#stay.storage).forgetRoom(seen.room);
    const isReplaced = kind === "replace";
    // Without an answer: a new player may need a moment, and a freed one is surely gone.
    const unknown: Speaker = { status: isReplaced ? "looking" : "unpaired" };
    const speaker = found.ok ? speakerFrom(found.value, "looking") : unknown;
    this.#stay.arrive(speaker, found.ok ? (found.value.pairing ?? null) : null, {
      isBusy: false,
      question: null,
      moving: null,
      notice: isReplaced ? "Player paired." : "Speaker unpaired.",
      problem: found.ok ? null : wordsFor(found.reason),
    });
  }

  #stale(seen: Seen, found: Found, reason: string): void {
    this.#forgetEnded(seen, found);
    const changes = { isBusy: false, question: null, moving: null, problem: wordsFor(reason) };
    this.#take(found, changes);
  }

  #take(found: Found, changes: Partial<HomeState>): void {
    const speaker = found.ok ? speakerFrom(found.value, "offline") : null;
    this.#stay.arrive(speaker, found.ok ? (found.value.pairing ?? null) : null, changes);
  }

  /** A person has one room at most, so any other answer means the one they saw has ended. */
  #forgetEnded(seen: Seen, found: Found): void {
    if (seen.room === null || !found.ok || found.value.room?.id === seen.room) return;
    rememberedRooms(this.#stay.storage).forgetRoom(seen.room);
  }
}

const isSignedOut = (reply: { ok: boolean; reason?: string }) => reply.reason === "signed-out";
/** Nothing that says what happened came back. */
const lost = (reply: { ok: boolean; reason?: string }) => reply.reason === "try-again";
