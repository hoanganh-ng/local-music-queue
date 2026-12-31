import type { Fetch } from "./api.ts";
import type { Socket, SocketEvents } from "./room-connection.ts";
import type { SessionChannel } from "./signed-out.ts";

/** Everything a page needs from outside, so that tests can stand in for it. */
export type Environment = {
  fetch: Fetch;
  openSocket: (room: string, deliberate: boolean, events: SocketEvents) => Socket;
  copy: (text: string) => Promise<void>;
  later: (ms: number, run: () => void) => () => void;
  now: () => number;
  random: () => number;
  storage: Storage;
  channel: SessionChannel;
};
