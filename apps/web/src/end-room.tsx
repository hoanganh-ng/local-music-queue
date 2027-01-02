import { useRef } from "preact/hooks";
import { Modal } from "./modal.tsx";
import type { Refusal } from "./page-actions.ts";
import type { RoomConnection } from "./room-connection.ts";
import { wordsFor } from "./wording.ts";

type Props = {
  connection: RoomConnection;
  turn: number; // of what the page shows
  /** While the room sleeps no music stops, and no song waits to be played. */
  isAsleep?: boolean;
  isOpen: boolean;
  opener: preact.RefObject<HTMLButtonElement | null>;
  close: () => void;
};

export function EndRoom({ connection, turn, isAsleep = false, isOpen, opener, close }: Props) {
  // A refusal from before the dialog was opened is not about what is asked now.
  const old = useRef<Refusal | null>(null);
  const { refused, unanswered } = connection.state;
  const shownTurn = useRef(turn);
  if (!isOpen) {
    old.current = refused;
    shownTurn.current = turn;
  }
  const isEnding = unanswered.includes("end-room");
  const isNews = refused?.action === "end-room" && refused !== old.current;
  return (
    <Modal isOpen={isOpen} heading="End this room?" opener={opener} close={close}>
      <p>
        {isAsleep
          ? "Its songs, its activity and its link are gone for good. The next start makes an empty room with a new link."
          : "The music stops and the room is removed for everyone. Waiting songs are lost."}
      </p>
      {isNews && (
        <p class="refused" role="alert">
          {wordsFor(refused.reason)}
        </p>
      )}
      <div class="choices">
        <button
          type="button"
          class="btn"
          aria-disabled={isEnding || undefined}
          onClick={() => {
            if (!isEnding) close();
          }}
        >
          {isAsleep ? "Cancel" : "Keep the room"}
        </button>
        <button
          type="button"
          class="btn main"
          aria-disabled={isEnding || undefined}
          onClick={() => connection.end(shownTurn.current)}
        >
          End room
        </button>
      </div>
    </Modal>
  );
}
