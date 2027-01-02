import type { Seen, Speaker } from "./api.ts";
import { type Switch, sleepingOn, switchQuestion, whyNotStarted } from "./switch-question.ts";
import { listed, type Stay } from "./use-home.ts";

type Wanted = {
  readonly pairing: string;
  readonly wakes: Seen | null;
  readonly switching: Switch | null;
};

/** Starting a speaker, which first asks if another one's room is open. */
export class SpeakerStart {
  readonly #stay: Stay;

  constructor(stay: Stay) {
    this.#stay = stay;
  }

  async start(pairing: string): Promise<void> {
    const { account, isBusy } = this.#stay.state();
    if (isBusy || account.phase !== "signed-in") return;
    const question = switchQuestion(account.speakers, pairing);
    // Old words go, so that the same ones are heard again if they come back.
    if (question !== null) {
      return this.#stay.set({ question: asSwitch(question), notice: null, problem: null });
    }
    await this.#send({ pairing, wakes: sleepingOn(account.speakers, pairing), switching: null });
  }

  /** The person has agreed to stop the room that the question names. */
  async confirm(): Promise<void> {
    const { question, isBusy } = this.#stay.state();
    if (isBusy || question?.kind !== "switch") return;
    const { pairing, wakes } = question;
    await this.#send({ pairing, wakes, switching: question });
  }

  async #send(wanted: Wanted): Promise<void> {
    this.#stay.set({ isBusy: true, notice: null, problem: null });
    const isCurrent = this.#stay.hold();
    const { pairing, wakes, switching } = wanted;
    const sleeps = switching?.sleeps ?? null;
    const reply = await this.#stay.api.start({ pairing, wakes, sleeps });
    if (!isCurrent()) return;
    if (reply.ok) {
      this.#stay.set({ isBusy: false, question: null });
      return this.#stay.open(reply.value.room);
    }
    if (reply.reason === "signed-out") return this.#stay.signedOut();
    // What is there says more than the answer: it may have been lost, or overtaken.
    const speakers = listed(await this.#stay.api.speakers());
    if (!isCurrent()) return;
    this.#refused(reply.reason, speakers, wanted);
  }

  #refused(reason: string, speakers: readonly Speaker[] | null, wanted: Wanted): void {
    const { pairing, switching } = wanted;
    const room = speakers?.find((each) => each.pairing === pairing)?.room;
    const done = { isBusy: false, question: null };
    if (room) {
      this.#stay.arrive(speakers, done, false);
      this.#stay.open(room.id);
      return;
    }
    // Never asked yet, so it is asked now.
    const first = reason === "other-room-open" && switching === null && speakers;
    const again = first && switchQuestion(speakers, pairing);
    const changes = again
      ? { question: asSwitch(again) }
      : { problem: whyNotStarted(reason, switching) };
    this.#stay.arrive(speakers, { ...done, ...changes }, false);
  }
}

const asSwitch = (question: Switch) => ({ kind: "switch", ...question }) as const;
