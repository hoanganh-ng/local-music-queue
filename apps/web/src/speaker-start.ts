import { type Seen, type Speaker, seenOf } from "./api.ts";
import { calledOnHome } from "./speaker.ts";
import { listed, type Question, type Stay } from "./use-home.ts";
import { wordsFor } from "./wording.ts";

type Switch = Extract<Question, { kind: "switch" }>;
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
    if (question !== null) return this.#stay.set({ question, notice: null, problem: null });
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
    const isOtherRoom = reason === "other-room-open";
    // Never asked yet, so it is asked now. A question that named another room is not put again
    // with the same words: the person starts anew, and sees the cards first.
    const first = isOtherRoom && switching === null && speakers;
    const again = first && switchQuestion(speakers, pairing);
    const problem =
      isOtherRoom && switching !== null
        ? "The open room changed. Try again."
        : why(reason, switching);
    const changes = again ? { question: again } : { problem };
    this.#stay.arrive(speakers, { ...done, ...changes }, false);
  }
}

function why(reason: string, switching: Switch | null): string {
  if (reason !== "start-failed-after-sleep" || switching === null) return wordsFor(reason);
  const { sleepsCalled, called } = switching;
  return `The room at ${sleepsCalled} is asleep, but ${called} could not start. Try again.`;
}

/** What the card shows beside its button. */
function sleepingOn(speakers: readonly Speaker[], pairing: string): Seen | null {
  return seenOf(speakers.find((each) => each.pairing === pairing)?.sleeping ?? null);
}

/** Null if no other speaker has an open room. */
function switchQuestion(speakers: readonly Speaker[], pairing: string): Switch | null {
  const other = speakers.find((each) => each.room && each.pairing !== pairing);
  if (!other?.room) return null;
  return {
    kind: "switch",
    pairing,
    called: calledOnHome(speakers, pairing),
    wakes: sleepingOn(speakers, pairing),
    sleeps: { id: other.room.id, turn: other.room.turn },
    sleepsCalled: calledOnHome(speakers, other.pairing),
  };
}
