import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { useLayoutEffect, useRef } from "preact/hooks";
import { ActivityDrawer } from "./activity-drawer.tsx";
import { AddSong } from "./add-song.tsx";
import { CurrentSong } from "./current-song.tsx";
import { Dock } from "./dock.tsx";
import type { Environment } from "./environment.ts";
import { isPanelOpen } from "./panel-words.ts";
import { PhoneHeader } from "./phone-header.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { RoomDialogs, useOpenDialog } from "./room-dialogs.tsx";
import { RoomTabs } from "./room-tabs.tsx";
import { RoomWarnings } from "./room-warnings.tsx";
import { RunningVote } from "./skip-vote.tsx";
import { useFocusInView } from "./use-focus-in-view.ts";
import { useFrameFocus } from "./use-frame-focus.ts";
import { useIsNarrow } from "./use-is-narrow.ts";
import { useSongColour } from "./use-song-colour.ts";
import { useVoteFocus } from "./use-vote-focus.ts";

type Props = { connection: RoomConnection; view: RoomView; environment: Environment };

export function RoomContents({ connection, view, environment }: Props) {
  useSongColour(environment, view.current?.song.videoId ?? null);
  const field = useRef<HTMLInputElement>(null);
  const isNarrow = useIsNarrow();
  // Read while drawing: a wider window takes the drawer and its tab away, and the focus with them.
  const isDrawerHeld = document.activeElement?.closest(".pull, .drawer") != null;
  const isFinding = isPanelOpen(connection.state);
  // On a phone the header steps back with the queue, and a running vote is away.
  const isCovered = isFinding && isNarrow;
  const list = useSetAside(isFinding, field);
  const frame = useSetAside(isCovered, field);
  const voting = useRef<HTMLDivElement>(null);
  useVoteFocus(isNarrow, isCovered, field);
  useFrameFocus(isNarrow, frame);
  useFocusInView(isNarrow);
  const dialog = useOpenDialog(view, isNarrow);
  const bar = { connection, view };
  return (
    <div class={isFinding ? "room is-finding" : "room"}>
      {/* Only the dock or the header changes with the width. The rest stays the same elements,
          so that nothing typed or open is lost. The style sheets do the arranging. */}
      <RoomDialogs {...bar} environment={environment} dialog={dialog}>
        <div class="frame" ref={frame}>
          {isNarrow ? <PhoneHeader {...bar} /> : <Dock {...bar} />}
        </div>
        {isNarrow && <ActivityDrawer connection={connection} view={view} />}
        <main class="page">
          <div class="adding">
            {view.actions.includes("search") && (
              <AddSong
                connection={connection}
                view={view}
                field={field}
                later={environment.later}
              />
            )}
          </div>
          {/* A browser lets Tab reach what only scrolls: not while all of it is covered. */}
          <div class="halves" tabIndex={isCovered ? -1 : undefined}>
            <RoomWarnings status={connection.state.status} view={view} />
            <CurrentSong
              connection={connection}
              view={view}
              environment={environment}
              isNarrow={isNarrow}
              isCovered={isCovered}
              field={field}
              voting={voting}
            />
            <div class="list" ref={list}>
              <RoomTabs
                connection={connection}
                view={view}
                isNarrow={isNarrow}
                isCovered={isFinding}
                isBehindDialog={dialog.shown !== null}
                isDrawerOpen={dialog.shown === "activity"}
                isDrawerHeld={isDrawerHeld}
              />
            </div>
          </div>
          {isNarrow && (
            <div class="voting" ref={voting}>
              <RunningVote connection={connection} view={view} environment={environment} />
            </div>
          )}
        </main>
      </RoomDialogs>
    </div>
  );
}

/** While results are open, what they cover cannot be used. A focus inside it would be lost. */
function useSetAside(isAside: boolean, instead: preact.RefObject<HTMLInputElement | null>) {
  const area = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = area.current;
    if (element === null) return;
    if (isAside && element.contains(document.activeElement)) instead.current?.focus();
    element.inert = isAside;
  }, [isAside, instead]);
  return area;
}
