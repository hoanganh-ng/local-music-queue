import type {
  CommandId,
  ConnectionId,
  EntryId,
  EpochMs,
  PairingId,
  PersonId,
  PlayId,
  RoomId,
} from "../domain/ids.ts";
import type { FoundVideo, VideoId } from "../domain/song.ts";
import type { Connections, Delivery } from "../ports/connections.ts";
import type { Players } from "../ports/players.ts";
import type { RegistrySteps } from "../ports/registry-steps.ts";
import type { RegistryStore } from "../ports/registry-store.ts";
import type { RoomSteps } from "../ports/room-steps.ts";
import type { RoomStore } from "../ports/room-store.ts";
import type { LogLine } from "./log-line.ts";
import type { ScreenView } from "./room-view.ts";
import type { PageView } from "./sleeping-view.ts";

export type WantedPlay = {
  readonly id: PlayId;
  readonly videoId: VideoId;
  readonly fromSeconds: number;
};

export type RoomMessage =
  | PageView
  | { readonly type: "screen"; readonly view: ScreenView }
  | { readonly type: "log"; readonly lines: readonly LogLine[] }
  | {
      readonly type: "results";
      readonly lookup: CommandId;
      readonly videos: readonly FoundVideo[];
    }
  | {
      readonly type: "lookup-failed";
      readonly lookup: CommandId;
      readonly reason: "timed-out" | "player-failed";
    }
  | { readonly type: "room-ended" }
  // To the player. "playback" is the whole wanted state; the highest number wins.
  | {
      readonly type: "playback";
      readonly number: number;
      readonly play: WantedPlay | null;
      readonly isPaused: boolean;
      readonly volume: number;
    }
  | { readonly type: "search"; readonly lookup: CommandId; readonly text: string }
  | { readonly type: "resolve"; readonly lookup: CommandId; readonly videoId: VideoId }
  | { readonly type: "find-mix"; readonly lookup: EntryId; readonly seed: VideoId };

export type Deps = {
  readonly rooms: RoomStore;
  readonly registry: RegistryStore;
  readonly connections: Connections;
  readonly delivery: Delivery<RoomMessage>;
  readonly players: Players;
  readonly roomSteps: RoomSteps;
  readonly registrySteps: RegistrySteps;
  readonly now: () => EpochMs;
  readonly newId: () => string;
  readonly randomBytes: () => Uint8Array;
};

export type RoomDeps = Pick<
  Deps,
  "rooms" | "connections" | "delivery" | "registrySteps" | "now" | "newId"
>;
export type RegistryDeps = Pick<
  Deps,
  "registry" | "players" | "roomSteps" | "now" | "newId" | "randomBytes"
>;

// The person, connection and pairing below come from the adapter's verified connection, never from
// message text. The command comes from the page and is new for each deliberate action.
export type MemberRequest = {
  readonly room: RoomId;
  readonly person: PersonId;
  readonly connection: ConnectionId;
  readonly command: CommandId;
  readonly turn: number; // the one the page showed
};

export type PlayerSource = {
  readonly room: RoomId;
  readonly pairing: PairingId;
  readonly connection: ConnectionId;
};
