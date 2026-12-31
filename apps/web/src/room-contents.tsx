import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useLayoutEffect, useRef } from "preact/hooks";
import { CurrentSong } from "./current-song.tsx";
import { EndRoom } from "./end-room.tsx";
import type { Environment } from "./environment.ts";
import { isPanelOpen } from "./panel-words.ts";
import { QueueList } from "./queue-list.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { RoomWarnings } from "./room-warnings.tsx";
import { TopBar } from "./top-bar.tsx";
import { useSongColour } from "./use-song-colour.ts";

type Props = { connection: RoomConnection; view: RoomView; environment: Environment };

export function RoomContents({ connection, view, environment }: Props) {
  useSongColour(environment, view.current?.song.videoId ?? null);
  const field = useRef<HTMLInputElement>(null);
  const isFinding = isPanelOpen(connection.state);
  const list = useSetAside(isFinding, field);
  return (
    <div class={isFinding ? "room is-finding" : "room"}>
      <TopBar connection={connection} view={view} copy={environment.copy} field={field} />
      <RoomWarnings status={connection.state.status} view={view} />
      <main class="page">
        <CurrentSong connection={connection} view={view} environment={environment} />
        <div class="list" ref={list}>
          <QueueList connection={connection} view={view} />
          {view.actions.includes("end-room") && <EndRoom connection={connection} />}
        </div>
      </main>
    </div>
  );
}

/** While results are open the queue cannot be used. A focus inside it would be lost. */
function useSetAside(isAside: boolean, instead: preact.RefObject<HTMLInputElement | null>) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = list.current;
    if (element === null) return;
    if (isAside && element.contains(document.activeElement)) instead.current?.focus();
    element.inert = isAside;
  }, [isAside, instead]);
  return list;
}
