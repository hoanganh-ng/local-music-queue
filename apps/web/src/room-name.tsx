import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useContext } from "preact/hooks";
import { Icon } from "./icon.tsx";
import { DialogOpener } from "./room-dialogs.tsx";

/** At the top of the song's side, whether or not a song plays. */
export function RoomName({ view }: { view: RoomView }) {
  const open = useContext(DialogOpener);
  // Only the owner is told which speaker it is. An older room says neither this nor the name.
  const canRename = view.speaker != null;
  return (
    <p class={canRename ? "room-name has-pencil" : "room-name"}>
      {view.name ? (
        <>
          <span class="spoken">Room </span>
          {/* Its own direction, so that "…" takes the end of the name in any writing. */}
          <strong class="named" dir="auto">
            {view.name}
          </strong>
        </>
      ) : (
        <>
          <small>Room</small> <strong>{view.code}</strong>
        </>
      )}
      {canRename && (
        <button
          type="button"
          class="btn plain round"
          aria-label="Rename"
          title="Rename"
          data-opens="name"
          onClick={(event) => open("name", event.currentTarget)}
        >
          <Icon name="pencil" />
        </button>
      )}
    </p>
  );
}
