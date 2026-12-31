import { useRef, useState } from "preact/hooks";
import { Modal } from "./modal.tsx";
import { OpeningButton } from "./opening-button.tsx";
import type { Refusal } from "./page-actions.ts";
import type { RoomConnection } from "./room-connection.ts";
import { wordsFor } from "./wording.ts";

export function EndRoom({ connection }: { connection: RoomConnection }) {
  const [isOpen, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  // A refusal from before the dialog was opened is not about what is asked now.
  const old = useRef<Refusal | null>(null);
  const { refused, unanswered } = connection.state;
  const isEnding = unanswered.includes("end-room");
  const isNews = refused?.action === "end-room" && refused !== old.current;
  const open = () => {
    old.current = refused;
    setOpen(true);
  };
  return (
    <div class="leave">
      <OpeningButton icon="end" words="End room" opener={opener} onClick={open} />
      <Modal isOpen={isOpen} heading="End this room?" opener={opener} close={() => setOpen(false)}>
        <p>The music stops and the room is removed for everyone. Waiting songs are lost.</p>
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
              if (!isEnding) setOpen(false);
            }}
          >
            Keep the room
          </button>
          <button
            type="button"
            class="btn main"
            aria-disabled={isEnding || undefined}
            onClick={() => connection.end()}
          >
            End room
          </button>
        </div>
      </Modal>
    </div>
  );
}
