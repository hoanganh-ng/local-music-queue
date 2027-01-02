import { useLayoutEffect, useMemo, useState } from "preact/hooks";
import { type Api, createApi, type Seen, type Speaker, seenOf } from "./api.ts";
import type { Environment } from "./environment.ts";
import { rememberedRooms } from "./remembered-rooms.ts";
import { isAbsent } from "./speaker.ts";
import { SpeakerChange } from "./speaker-change.ts";
import { SpeakerStart } from "./speaker-start.ts";
import { wordsFor } from "./wording.ts";

const secondTryMs = 3000;

export type Account =
  | { readonly phase: "loading" | "signed-out" | "unknown" }
  | {
      readonly phase: "signed-in";
      readonly name: string;
      readonly speakers: readonly Speaker[]; // in the order they were paired
      /** A speaker that is not there has not been asked about often enough to call it away. */
      readonly isLooking: boolean;
    };

/** Asked in a dialog. It keeps the words it was asked with, whatever happens meanwhile. */
export type Question =
  | {
      readonly kind: "switch";
      readonly pairing: string;
      readonly called: string;
      readonly wakes: Seen | null;
      readonly sleeps: Seen; // the room the person is asked about, and its speaker
      readonly sleepsCalled: string;
    }
  | {
      readonly kind: "unpair";
      readonly pairing: string;
      readonly called: string;
      readonly room: Seen | null; // its room, open or sleeping, as the person saw it
      readonly error: string | null;
    }
  | {
      readonly kind: "name";
      readonly pairing: string;
      readonly name: string; // what the field starts with
      readonly isNew: boolean; // asked right after pairing
      readonly error: string | null;
    };

export type HomeState = {
  readonly account: Account;
  readonly isBusy: boolean; // a button's request is on its way
  readonly notice: string | null; // what has just been done
  readonly problem: string | null; // why something has not
  readonly pairingError: string | null;
  readonly isCheckingByHand: boolean; // Check again was pressed and has not been answered
  readonly question: Question | null;
  readonly isAdding: boolean; // the steps for one more speaker are shown
};

type Found = Awaited<ReturnType<Api["speakers"]>>;

/** What a change needs from the visit to Home that it is part of. */
export type Stay = {
  readonly api: Api;
  state(): HomeState;
  set(changes: Partial<HomeState>): void;
  /** Answers false once what is asked now should no longer count. */
  hold(): () => boolean;
  /** Takes what the cloud says now, as the last word over anything still on its way. */
  arrive(speakers: readonly Speaker[] | null, changes: Partial<HomeState>, look?: boolean): void;
  open(room: string): void;
  forgetRoom(room: string): void;
  signedOut(): void;
};

/** The speakers of an answer, or null if it did not come. */
export const listed = (found: Found) => (found.ok ? found.value.speakers : null);

/** One stay on the Home page: who is here, and what the cloud says about their speakers. */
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
    isCheckingByHand: false,
    question: null,
    isAdding: false,
  };
  readonly change: SpeakerChange;
  readonly starting: SpeakerStart;
  // Raised whenever earlier answers must no longer count.
  #generation = 0;
  #isAsking = false;
  #cancelSecondTry: (() => void) | null = null;

  constructor(environment: Environment, open: (target: { room: string }) => void) {
    this.#environment = environment;
    this.#api = createApi(environment.fetch);
    this.#open = open;
    this.change = new SpeakerChange(this.#stay());
    this.starting = new SpeakerStart(this.#stay());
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
    const found = me.ok ? await this.#api.speakers() : me;
    if (generation !== this.#generation) return;
    this.#isAsking = false;
    if (me.ok && found.ok) {
      const { speakers } = found.value;
      const { name } = me.value;
      this.#set({ account: { phase: "signed-in", name, speakers, isLooking: true } });
      if (speakers.some(isAbsent)) this.#trySoon();
      return;
    }
    const reason = found.ok ? "try-again" : found.reason;
    if (reason === "signed-out") this.#signedOut();
    else this.#set({ account: { phase: "unknown" }, problem: wordsFor(reason) });
  }

  /** Asks once about the speakers. What is shown stays until the answer is here. */
  async check(): Promise<void> {
    const { account, isAdding } = this.#state;
    if (this.#isAsking || account.phase !== "signed-in") return;
    this.#isAsking = true;
    const generation = this.#generation;
    // With these shown, the question is our own and a failure to ask it says nothing.
    const { speakers } = account;
    const isQuiet = speakers.length === 0 || speakers.some((each) => each.room) || isAdding;
    const reply = await this.#api.speakers();
    if (generation !== this.#generation) return;
    this.#isAsking = false;
    if (reply.ok) this.#showChecked(reply.value.speakers);
    else if (reply.reason === "signed-out") this.#signedOut();
    else if (!isQuiet) this.#set({ problem: wordsFor(reply.reason), isCheckingByHand: false });
    else this.#stopLooking();
  }

  /** Where a failure is not said, the card and Check again have to tell what is missing. */
  #stopLooking(): void {
    const { account } = this.#state;
    if (account.phase !== "signed-in") return;
    this.#set({ account: { ...account, isLooking: false }, isCheckingByHand: false });
  }

  async checkAgain(): Promise<void> {
    // The note goes, so that the same failure is heard again if it comes back.
    this.#set({ problem: null, isCheckingByHand: true });
    await this.check();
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
    await this.check();
  }

  #trySoon(): void {
    this.#cancelSecondTry = this.#environment.later(secondTryMs, () => {
      this.#cancelSecondTry = null;
      void this.check();
    });
  }

  #stay(): Stay {
    return {
      api: this.#api,
      state: () => this.#state,
      set: (changes) => this.#set(changes),
      hold: () => {
        const generation = this.#generation;
        return () => generation === this.#generation;
      },
      arrive: (speakers, changes, look) => this.#arrive(speakers, changes, look),
      open: (room) => this.#open({ room }),
      forgetRoom: (room) => rememberedRooms(this.#environment.storage).forgetRoom(room),
      signedOut: () => this.#signedOut(),
    };
  }

  /** What is known after a change, if anything is. `look` starts looking for a speaker again. */
  #arrive(speakers: readonly Speaker[] | null, changes: Partial<HomeState>, look?: boolean): void {
    // A check sent before the change must not undo it.
    this.#dropAnswers();
    const { account } = this.#state;
    if (speakers !== null && account.phase === "signed-in") {
      this.#show(speakers, look ?? account.isLooking);
    }
    this.#set(changes);
    const now = this.#state.account;
    // The dropped second try is made again, for one that is still looked for.
    if (now.phase === "signed-in" && now.isLooking && now.speakers.some(isAbsent)) this.#trySoon();
  }

  #show(speakers: readonly Speaker[], isLooking: boolean): void {
    const { account, isAdding } = this.#state;
    if (account.phase !== "signed-in") return;
    this.#forgetEnded(account.speakers, speakers);
    // With no speaker left, there is none to add one to.
    const stillAdding = isAdding && speakers.length > 0;
    this.#set({ account: { ...account, speakers, isLooking }, isAdding: stillAdding });
  }

  /** A room of one's own that is shown neither open nor asleep any more has ended. */
  #forgetEnded(before: readonly Speaker[], now: readonly Speaker[]): void {
    const left = new Set(now.flatMap((each) => [each.room?.id, each.sleeping?.id]));
    for (const room of before.flatMap((each) => [each.room, each.sleeping])) {
      if (room && !left.has(room.id)) {
        rememberedRooms(this.#environment.storage).forgetRoom(room.id);
      }
    }
  }

  #showChecked(speakers: readonly Speaker[]): void {
    const { account, notice } = this.#state;
    const isSame = account.phase === "signed-in" && sameStates(account.speakers, speakers);
    this.#show(speakers, false);
    // What was just done is old news once a speaker has moved on from it.
    this.#set({ notice: isSame ? notice : null, problem: null, isCheckingByHand: false });
  }

  #signedOut(): void {
    this.#dropAnswers();
    const account: Account = { phase: "signed-out" };
    const cleared = { notice: null, problem: null, pairingError: null, isCheckingByHand: false };
    this.#set({ question: null, isAdding: false });
    this.#set({ account, isBusy: false, ...cleared });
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

/** Names may differ: naming one changes nothing about what it is doing. */
function sameStates(before: readonly Speaker[], now: readonly Speaker[]): boolean {
  const states = (speakers: readonly Speaker[]) =>
    JSON.stringify(
      speakers.map((each) => [
        each.pairing,
        each.isWaiting,
        seenOf(each.room),
        seenOf(each.sleeping),
      ]),
    );
  return states(before) === states(now);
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
