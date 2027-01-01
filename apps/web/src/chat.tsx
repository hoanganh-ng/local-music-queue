import type { LogLine } from "@lmq/protocol/log-line.ts";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { ChatLine } from "./chat-line.tsx";
import { authorOf } from "./log-words.ts";
import { onePress } from "./one-press.ts";
import { OpeningButton } from "./opening-button.tsx";
import type { RoomConnection } from "./room-connection.ts";
import { useChatPlace } from "./use-chat-place.ts";

const quietMs = 10 * 60_000;

type Props = {
  connection: RoomConnection;
  /** In the drawer, which opens at the newest line. Else where the reader was. */
  isFromNewest?: boolean;
  /** Only pulled into view: where it stands is not where the reader was. */
  isPreview?: boolean;
};

/**
 * What happened in the room, shaped like a chat, the newest at the bottom. It is not a live
 * region: it would interrupt at every song.
 */
export function Chat({ connection, isFromNewest = false, isPreview = false }: Props) {
  const { activity, status } = connection.state;
  const { box, content, follow } = useChatPlace(connection, isFromNewest, isPreview);
  const older = useRef<HTMLButtonElement>(null);
  useFocusWhenGone(older, box);
  // Drawn again only for other lines: there can be 500, and the page is drawn at every event.
  const lines = useMemo(() => <Lines lines={activity.lines} />, [activity.lines]);
  return (
    // Where Show older stands while the keyboard is on it.
    <div class="chat-frame">
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area must take the focus, or the keyboard cannot scroll it */}
      <section class="chat" ref={box} {...follow} aria-label="Activity" tabIndex={0}>
        <div class="chat-content" ref={content}>
          {activity.hasOlder && (
            <div class="older">
              <OpeningButton
                icon="up"
                words="Show older"
                opener={older}
                isOff={activity.isAsking || status === "connecting"}
                {...onePress(() => connection.readOlder())}
              />
            </div>
          )}
          {lines}
        </div>
      </section>
    </div>
  );
}

function Lines({ lines }: { lines: readonly LogLine[] }) {
  const isTimed = lines.map((line, at) => {
    const before = lines[at - 1];
    return before === undefined || line.at - before.at >= quietMs;
  });
  /** Whether the line at this place carries on the messages of the one above it. */
  const isSameRow = (at: number) => {
    const [above, below] = [lines[at - 1], lines[at]];
    if (above === undefined || below === undefined || isTimed[at]) return false;
    const [one, other] = [authorOf(above), authorOf(below)];
    return one !== null && one.name === other?.name && one.isMine === other.isMine;
  };
  return (
    <ol>
      {lines.map((line, at) => (
        <ChatLine
          key={line.cursor}
          line={line}
          isTimed={isTimed[at] === true}
          isFirst={!isSameRow(at)}
          isLast={!isSameRow(at + 1)}
        />
      ))}
    </ol>
  );
}

/** When nothing is older, the button goes. Its focus moves to the chat itself. */
function useFocusWhenGone(
  button: preact.RefObject<HTMLButtonElement | null>,
  instead: preact.RefObject<HTMLElement | null>,
) {
  // Read while drawing, when the button is still there.
  const held = document.activeElement === button.current ? button.current : null;
  useLayoutEffect(() => {
    if (held === null || held.isConnected) return;
    const now = document.activeElement;
    if (now === null || now === document.body || now === held) {
      instead.current?.focus({ preventScroll: true });
    }
  });
}
