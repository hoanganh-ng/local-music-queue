import type { PlayerId, RoomId } from "../domain/ids.ts";

export type PlayerNotice =
  { readonly type: "go-to-room"; readonly room: RoomId } | { readonly type: "get-pairing-code" };

/** The players waiting at the Registry. */
export type Players = {
  isOnline(player: PlayerId): boolean;
  send(player: PlayerId, notice: PlayerNotice): Promise<void>;
};
