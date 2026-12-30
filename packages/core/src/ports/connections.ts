import type { ConnectionId, PersonId, RoomId } from "../domain/ids.ts";

export type Connection = { readonly id: ConnectionId; readonly person: PersonId | "screen" };

/** The pages open in a room, never the player. */
export type Connections = { inRoom(room: RoomId): readonly Connection[] };

export type Delivery<Message> = { send(to: ConnectionId, message: Message): Promise<void> };
