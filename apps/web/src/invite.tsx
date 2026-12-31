import { useRef, useState } from "preact/hooks";
import { CopyLink } from "./copy-link.tsx";
import type { Environment } from "./environment.ts";
import { Modal } from "./modal.tsx";
import { OpeningButton } from "./opening-button.tsx";

export function Invite({ code, copy }: { code: string; copy: Environment["copy"] }) {
  const [isOpen, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <OpeningButton icon="invite" words="Invite" opener={opener} onClick={() => setOpen(true)} />
      <Modal isOpen={isOpen} heading="Invite people" opener={opener} close={() => setOpen(false)}>
        <p>Share the link. Nothing to install.</p>
        <p class="room-code">{code}</p>
        <CopyLink link={`${window.location.origin}/r/${code}`} copy={copy} />
        <div class="choices">
          <button type="button" class="btn" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      </Modal>
    </>
  );
}
