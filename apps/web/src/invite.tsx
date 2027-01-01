import { CopyLink } from "./copy-link.tsx";
import type { Environment } from "./environment.ts";
import { Modal } from "./modal.tsx";

type Props = {
  code: string;
  copy: Environment["copy"];
  isOpen: boolean;
  opener: preact.RefObject<HTMLButtonElement | null>;
  close: () => void;
};

export function Invite({ code, copy, isOpen, opener, close }: Props) {
  return (
    <Modal isOpen={isOpen} heading="Invite people" opener={opener} close={close}>
      <p>Share the link. Nothing to install.</p>
      <p class="room-code">{code}</p>
      <CopyLink link={`${window.location.origin}/r/${code}`} copy={copy} />
      <div class="choices">
        <button type="button" class="btn" onClick={close}>
          Close
        </button>
      </div>
    </Modal>
  );
}
