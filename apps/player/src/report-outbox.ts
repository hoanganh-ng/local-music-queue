import type { PlayId } from "@lmq/core/domain/ids.ts";
import type { FailureReason } from "@lmq/protocol/failure-reasons.ts";
import type { FromPlayer } from "@lmq/protocol/from-player.ts";

const REPEAT_MS = 5_000;

export type QueuedReport =
  | { readonly type: "started" | "ended"; readonly play: PlayId }
  | { readonly type: "failed"; readonly play: PlayId; readonly why: FailureReason };

type Pending = { readonly report: number; readonly message: FromPlayer };

export class ReportOutbox {
  readonly #send: (message: FromPlayer) => void;
  readonly #later: (ms: number, run: () => void) => () => void;
  readonly #pending: Pending[] = [];
  #next = 1;
  #cancel: (() => void) | null = null;

  constructor(deps: {
    send: (message: FromPlayer) => void;
    later: (ms: number, run: () => void) => () => void;
  }) {
    this.#send = deps.send;
    this.#later = deps.later;
  }

  add(report: QueuedReport): void {
    const message = numbered(this.#next, report);
    this.#next += 1;
    this.#pending.push({ report: message.report, message });
    if (this.#pending.length === 1) this.#flush();
  }

  received(report: number): void {
    if (this.#pending[0]?.report !== report) return;
    this.#pending.shift();
    this.#stop();
    this.#flush();
  }

  resend(): void {
    this.#stop();
    this.#flush();
  }

  empty(): void {
    this.#pending.length = 0;
    this.#stop();
  }

  #flush(): void {
    const first = this.#pending[0];
    if (first === undefined) return;
    this.#send(first.message);
    this.#cancel = this.#later(REPEAT_MS, () => this.#flush());
  }

  #stop(): void {
    this.#cancel?.();
    this.#cancel = null;
  }
}

function numbered(report: number, queued: QueuedReport): Extract<FromPlayer, { report: number }> {
  if (queued.type === "failed") {
    return { type: "failed", report, play: queued.play, why: queued.why };
  }
  return { type: queued.type, report, play: queued.play };
}
