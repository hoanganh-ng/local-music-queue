import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { AddSong } from "./add-song.tsx";
import type { Environment } from "./environment.ts";
import { Invite } from "./invite.tsx";
import { Logo } from "./logo.tsx";
import type { RoomConnection } from "./room-connection.ts";

type Props = {
  connection: RoomConnection;
  view: RoomView;
  copy: Environment["copy"];
  field: preact.RefObject<HTMLInputElement | null>;
};

/** Always in reach: the way Home, the room's code, adding a song and inviting. */
export function TopBar({ connection, view, copy, field }: Props) {
  return (
    <header class="top">
      <div class="id">
        <Logo isLink />
        <span>
          Room <strong>{view.code}</strong>
        </span>
      </div>
      <div class="adding">
        {view.actions.includes("search") && (
          <AddSong connection={connection} view={view} field={field} />
        )}
        <Invite code={view.code} copy={copy} />
      </div>
    </header>
  );
}
