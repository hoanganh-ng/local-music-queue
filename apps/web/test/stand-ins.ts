import type { PlayView, RoomView } from "@lmq/core/usecases/room-view.ts";
import { KEEP_ALIVE, parseMessage } from "@lmq/protocol/connection.ts";
import { FromPage } from "@lmq/protocol/from-page.ts";
import type { ToPage } from "@lmq/protocol/to-page.ts";
import type { Socket, SocketEvents } from "../src/room-connection.ts";

/** The other end of one page connection. The test plays the room. */
export class StandInSocket implements Socket {
  readonly sent: string[] = [];
  isClosed = false;

  readonly deliberate: boolean;
  readonly events: SocketEvents;
  readonly room: string;

  constructor(deliberate: boolean, events: SocketEvents, room = "") {
    this.deliberate = deliberate;
    this.events = events;
    this.room = room;
  }

  send(text: string): void {
    this.sent.push(text);
  }

  close(): void {
    this.isClosed = true;
  }

  get actions(): FromPage[] {
    return this.sent.flatMap((text) => {
      const message = parseMessage(FromPage, text);
      return message === null ? [] : [message];
    });
  }

  tell(message: ToPage): void {
    this.events.received(JSON.stringify(message));
  }

  pong(): void {
    this.events.received(KEEP_ALIVE.answer);
  }

  /** The room accepts: open, say who the page is, show the room. */
  accept(who = "person-1", view: RoomView = roomView()): void {
    this.events.opened();
    this.tell({ type: "welcome", who, expiresAt: 1, now: 1 });
    this.tell({ type: "room", view: view as Extract<ToPage, { type: "room" }>["view"] });
  }

  /** The room accepts a page while it sleeps. */
  acceptSleeping(view = sleepingView(), who = "person-1"): void {
    this.events.opened();
    this.tell({ type: "welcome", who, expiresAt: 1, now: 1 });
    this.tell({ type: "sleeping", view });
  }

  drop(code = 1006): void {
    this.events.closed(code);
  }
}

export function video(title = "First Song", videoId = "A1b2C3d4E_5") {
  return {
    videoId,
    title,
    channel: "A Channel",
    durationSeconds: 200,
    isLive: false,
  };
}

export function song(title: string, addedBy: string | null, videoId?: string) {
  const { isLive: _, ...details } = video(title, videoId);
  return { entry: `entry-${title}`, song: details, addedBy, isMine: false, canRemove: false };
}

type PlayChanges = {
  title?: string;
  addedBy?: string | null;
  videoId?: string;
  durationSeconds?: number | null;
  isStarting?: boolean;
  positionSeconds?: number;
  measuredAt?: number;
};

/** The current song. Unless told otherwise it plays 200 seconds, from second 0 at time 1. */
export function play(changes: PlayChanges = {}): PlayView {
  const { title = "Now Song", addedBy = "Anh", videoId, ...playing } = changes;
  const { durationSeconds = 200, isStarting = false } = playing;
  const { positionSeconds = 0, measuredAt = 1 } = playing;
  const view = song(title, addedBy, videoId);
  const current = {
    ...view,
    song: { ...view.song, durationSeconds },
    play: `play-${title}`,
    isStarting,
    positionSeconds,
    measuredAt,
  };
  return current as unknown as PlayView;
}

export function sleepingView(
  changes: Partial<Extract<ToPage, { type: "sleeping" }>["view"]> = {},
): Extract<ToPage, { type: "sleeping" }>["view"] {
  const view = { turn: 2, code: "ABCDEF", name: null, speaker: null, role: "owner" } as const;
  return { ...view, owner: "Robin", songs: 4, keptUntil: 1, ...changes };
}

export function roomView(changes: Record<string, unknown> = {}): RoomView {
  const view = {
    turn: 1,
    code: "ABCDEF",
    role: "guest",
    actions: ["search", "add-song", "vote"],
    voteBlocked: null,
    current: null,
    waiting: [],
    vote: null,
    kept: null,
    pausedBecause: null,
    volume: 100,
    isAutoQueueOn: true,
    afterQueue: "needs-a-song",
    isSpeakerOnline: true,
    endsAt: null,
    ownWaiting: { count: 0, limit: 5 },
    ...changes,
  };
  return view as unknown as RoomView;
}

/** Lets promises run until the condition holds. */
export async function until(condition: () => boolean): Promise<void> {
  for (let turn = 0; turn < 500; turn++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("The condition never held");
}
