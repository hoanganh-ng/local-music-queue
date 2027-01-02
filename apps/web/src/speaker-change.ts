import { type Speaker, seenOf } from "./api.ts";
import { calledOnHome } from "./speaker.ts";
import { listed, type Question, type Stay } from "./use-home.ts";
import { wordsFor } from "./wording.ts";

type Reply = { readonly ok: boolean; readonly reason?: string };
type Unpair = Extract<Question, { kind: "unpair" }>;

/** Pairing, naming and unpairing speakers, and the dialogs about them. */
export class SpeakerChange {
  readonly #stay: Stay;

  constructor(stay: Stay) {
    this.#stay = stay;
  }

  add(): void {
    if (this.#stay.state().isBusy) return;
    this.#stay.set({ isAdding: true, notice: null, problem: null, pairingError: null });
  }

  cancelAdding(): void {
    if (this.#stay.state().isBusy) return;
    this.#stay.set({ isAdding: false, pairingError: null, problem: null });
  }

  askName(pairing: string): void {
    const speaker = this.#find(pairing);
    if (speaker === undefined) return;
    const name = speaker.name ?? "";
    this.#ask({ kind: "name", pairing, name, isNew: false, error: null });
  }

  askUnpair(pairing: string): void {
    const { account } = this.#stay.state();
    const speaker = this.#find(pairing);
    if (account.phase !== "signed-in" || speaker === undefined) return;
    const called = calledOnHome(account.speakers, pairing);
    this.#ask({
      kind: "unpair",
      pairing,
      called,
      room: seenOf(speaker.room ?? speaker.sleeping),
      error: null,
    });
  }

  /** Also told when Escape has closed the dialog, which nothing here can hold back. */
  cancel(): void {
    if (this.#stay.state().question !== null) this.#stay.set({ question: null });
  }

  async pair(code: string): Promise<void> {
    const { account, isBusy } = this.#stay.state();
    if (isBusy || account.phase !== "signed-in") return;
    this.#stay.set({ isBusy: true, notice: null, problem: null, pairingError: null });
    const isCurrent = this.#stay.hold();
    const before = new Set(account.speakers.map((each) => each.pairing));
    const reply = await this.#stay.api.pair(code);
    const found = await this.#stay.api.speakers();
    if (!isCurrent()) return;
    if (isSignedOut(reply) || isSignedOut(found)) return this.#stay.signedOut();
    // The answer to pairing may have been lost after it had paired the player. A refusal is one,
    // whatever else has appeared meanwhile.
    const fresh = listed(found)?.filter((each) => !before.has(each.pairing)) ?? [];
    const only = !reply.ok && lost(reply) && fresh.length === 1 ? fresh[0] : undefined;
    const pairing = reply.ok ? reply.value.pairing : only?.pairing;
    if (pairing === undefined) {
      const refused = wordsFor(reply.ok ? "try-again" : reply.reason);
      return this.#stay.arrive(listed(found), { isBusy: false, pairingError: refused });
    }
    // Without the list, the new speaker is shown as one that is still looked for.
    const unseen = { pairing, name: null, isWaiting: false, room: null, sleeping: null };
    const speakers = listed(found) ?? [...account.speakers, unseen];
    const name = speakers.find((each) => each.pairing === pairing)?.name ?? "";
    const changes = {
      isBusy: false,
      isAdding: false,
      notice: "Player paired.",
      problem: found.ok ? null : wordsFor(found.reason),
      question: { kind: "name", pairing, name, isNew: true, error: null } as const,
    };
    // A player that has just been paired may need a moment to be back.
    this.#stay.arrive(speakers, changes, true);
  }

  /** The dialog stays until the cloud has said yes, because the room may not have the name. */
  async saveName(name: string): Promise<void> {
    const { question, isBusy } = this.#stay.state();
    if (question?.kind !== "name" || isBusy) return;
    this.#stay.set({ isBusy: true, question: { ...question, error: null } });
    const isCurrent = this.#stay.hold();
    const reply = await this.#stay.api.nameSpeaker({ pairing: question.pairing, name });
    const found = await this.#stay.api.speakers();
    if (!isCurrent()) return;
    if (isSignedOut(reply) || isSignedOut(found)) return this.#stay.signedOut();
    if (!reply.ok) return this.#failed(listed(found), wordsFor(reply.reason));
    const changes = { isBusy: false, question: null };
    const problem = found.ok ? null : wordsFor(found.reason);
    this.#stay.arrive(listed(found) ?? this.#renamed(question.pairing, name), {
      ...changes,
      problem,
    });
  }

  /** What is shown, with a name that the cloud has taken, made one line as the cloud does. */
  #renamed(pairing: string, typed: string): readonly Speaker[] | null {
    const { account } = this.#stay.state();
    if (account.phase !== "signed-in") return null;
    const name = typed.replace(/[\s\p{Cc}]+/gu, " ").trim() || null;
    return account.speakers.map((each) => (each.pairing === pairing ? { ...each, name } : each));
  }

  async unpair(): Promise<void> {
    const { question, isBusy } = this.#stay.state();
    if (question?.kind !== "unpair" || isBusy) return;
    this.#stay.set({ isBusy: true, question: { ...question, error: null } });
    const isCurrent = this.#stay.hold();
    const { pairing, room } = question;
    const reply = await this.#stay.api.unpair({ pairing, room });
    const found = await this.#stay.api.speakers();
    if (!isCurrent()) return;
    if (isSignedOut(reply) || isSignedOut(found)) return this.#stay.signedOut();
    const isGone = listed(found)?.every((each) => each.pairing !== pairing) ?? false;
    if (reply.ok || (lost(reply) && isGone)) return this.#unpaired(question, listed(found), found);
    // The room may have ended all the same. The question keeps what was seen, for another try.
    if (reply.reason !== "stale-confirmation") {
      return this.#failed(listed(found), wordsFor(reply.reason));
    }
    const problem = wordsFor(reply.reason);
    this.#stay.arrive(listed(found), { isBusy: false, question: null, problem });
  }

  #unpaired(question: Unpair, speakers: readonly Speaker[] | null, found: Reply): void {
    const { account } = this.#stay.state();
    if (account.phase !== "signed-in") return;
    if (question.room !== null) this.#stay.forgetRoom(question.room.id);
    // Without the list, the unpaired one is surely gone.
    const left = account.speakers.filter((each) => each.pairing !== question.pairing);
    this.#stay.arrive(speakers ?? left, {
      isBusy: false,
      question: null,
      notice: "Speaker unpaired.",
      problem: found.ok ? null : wordsFor(found.reason ?? "try-again"),
    });
  }

  /** Why is said in the dialog, or on the page if Escape has closed it meanwhile. */
  #failed(speakers: readonly Speaker[] | null, error: string): void {
    this.#stay.arrive(speakers, { isBusy: false });
    const { question } = this.#stay.state();
    if (question === null || question.kind === "switch") this.#stay.set({ problem: error });
    else this.#stay.set({ question: { ...question, error } });
  }

  #find(pairing: string): Speaker | undefined {
    const { account } = this.#stay.state();
    if (account.phase !== "signed-in") return undefined;
    return account.speakers.find((each) => each.pairing === pairing);
  }

  #ask(question: Question): void {
    if (this.#stay.state().isBusy) return;
    this.#stay.set({ question, notice: null, problem: null });
  }
}

const isSignedOut = (reply: Reply) => reply.reason === "signed-out";
/** Nothing that says what happened came back. */
const lost = (reply: Reply) => reply.reason === "try-again";
