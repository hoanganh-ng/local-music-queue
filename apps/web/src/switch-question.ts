import { type Seen, type Speaker, seenOf } from "./api.ts";
import { calledOnHome } from "./speaker.ts";
import { wordsFor } from "./wording.ts";

/** The question before another room goes to sleep, with everything that agreeing to it sends. */
export type Switch = {
  readonly pairing: string;
  readonly called: string;
  readonly wakes: Seen | null; // null: a start
  readonly sleeps: Seen; // the room the person is asked about, and its speaker
  readonly sleepsCalled: string;
};

/** What the card shows beside its button. */
export function sleepingOn(speakers: readonly Speaker[], pairing: string): Seen | null {
  return seenOf(speakers.find((each) => each.pairing === pairing)?.sleeping ?? null);
}

/** Null if no other speaker has an open room. */
export function switchQuestion(speakers: readonly Speaker[], pairing: string): Switch | null {
  const other = speakers.find((each) => each.room && each.pairing !== pairing);
  if (!other?.room) return null;
  return {
    pairing,
    called: calledOnHome(speakers, pairing),
    wakes: sleepingOn(speakers, pairing),
    sleeps: { id: other.room.id, turn: other.room.turn },
    sleepsCalled: calledOnHome(speakers, other.pairing),
  };
}

/** Why a start or a waking did not happen. `switching` is the question that was agreed to. */
export function whyNotStarted(reason: string, switching: Switch | null): string {
  if (switching === null) return wordsFor(reason);
  // Not put again with the same words: the person starts anew, and sees what is there first.
  if (reason === "other-room-open") return "The open room changed. Try again.";
  if (reason !== "start-failed-after-sleep") return wordsFor(reason);
  const { sleepsCalled, called } = switching;
  return `The room at ${sleepsCalled} is asleep, but ${called} could not start. Try again.`;
}
