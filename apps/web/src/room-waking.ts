import type { SleepingView } from "@lmq/core/usecases/sleeping-view.ts";
import { useState } from "preact/hooks";
import { createApi } from "./api.ts";
import type { Environment } from "./environment.ts";
import { type Switch, switchQuestion, whyNotStarted } from "./switch-question.ts";
import { listed } from "./use-home.ts";

type Props = {
  environment: Environment;
  room: string;
  sleeping: SleepingView;
  signIn: () => void;
};

/** What waking has come to. It counts only for the sleep that it was asked in. */
type Waking = {
  readonly turn: number;
  readonly isBusy: boolean;
  readonly question: Switch | null;
  readonly problem: string | null;
};

/** Waking the room from its page. A success needs nothing more: the room shows itself. */
export function useWaking({ environment, room, sleeping, signIn }: Props) {
  const { turn, speaker } = sleeping;
  const idle = { turn, isBusy: false, question: null, problem: null };
  const [kept, set] = useState<Waking>(idle);
  const state = kept.turn === turn ? kept : idle;

  async function send(question: Switch | null): Promise<void> {
    if (state.isBusy || speaker === null) return;
    const api = createApi(environment.fetch);
    // The old words go, so that the same ones are heard again if they come back.
    set({ ...idle, isBusy: true, question });
    const asked = { pairing: speaker, wakes: { id: room, turn }, sleeps: null };
    // Only what the cloud takes: the question also holds the names it was put with.
    const agreed = question && { pairing: speaker, wakes: question.wakes, sleeps: question.sleeps };
    const reply = await api.start(agreed ?? asked);
    // The button stays busy until the room shows itself, which takes this page away.
    if (reply.ok) return set({ ...idle, isBusy: true });
    if (reply.reason === "signed-out") return signIn();
    if (reply.reason === "other-room-open" && question === null) {
      const speakers = listed(await api.speakers());
      const other = speakers && switchQuestion(speakers, speaker);
      // With what the button stood beside, whatever the list says meanwhile.
      if (other) return set({ ...idle, question: { ...other, wakes: asked.wakes } });
    }
    set({ ...idle, problem: whyNotStarted(reply.reason, question) });
  }

  return {
    ...state,
    wake: () => void send(null),
    agree: () => void send(state.question),
    cancel: () => set(idle),
  };
}
