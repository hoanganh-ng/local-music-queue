import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { Icon } from "./icon.tsx";
import { onePress } from "./one-press.ts";
import type { RoomConnection } from "./room-connection.ts";

type Props = { connection: RoomConnection; view: RoomView };

const words: Record<RoomView["afterQueue"], string> = {
  "similar-songs": "Then similar songs",
  "needs-a-song": "Add a song. Similar ones follow.",
  "nothing-found": "No similar song found. Add one.",
  resting: "Resting. Add a song to go on.",
  stops: "Then the music stops",
};

/** The line at the end of the queue: what comes after it, and the owner's switch for that. */
export function QueueEnd({ connection, view }: Props) {
  const { afterQueue } = view;
  return (
    <div class={afterQueue === "similar-songs" ? "after" : "after is-quiet"}>
      <Icon name={afterQueue === "stops" ? "stop" : "auto"} />
      <p>{words[afterQueue]}</p>
      {view.actions.includes("switch-auto-queue") && (
        <AutoQueueSwitch connection={connection} isOn={view.isAutoQueueOn} />
      )}
    </div>
  );
}

function AutoQueueSwitch({ connection, isOn }: { connection: RoomConnection; isOn: boolean }) {
  // Not for an offline speaker: the switch is the room's own.
  const { status, unanswered } = connection.state;
  const isOff = status === "connecting" || unanswered.includes("switch-auto-queue");
  return (
    <button
      type="button"
      class="switch"
      role="switch"
      aria-checked={isOn}
      aria-label="Auto queue"
      title="Auto queue"
      // Never `disabled`, which would drop the focus.
      aria-disabled={isOff || undefined}
      // The answer may come before a second click, which would switch it back.
      {...onePress(() => {
        if (!isOff) connection.switchAutoQueue(!isOn);
      })}
    >
      <i />
    </button>
  );
}
