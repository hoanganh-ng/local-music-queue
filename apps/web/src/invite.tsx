import { CopyLink } from "./copy-link.tsx";
import type { Environment } from "./environment.ts";
import { Modal } from "./modal.tsx";
import { QrCode } from "./qr-code.tsx";

type Props = {
  code: string;
  name: string | null;
  copy: Environment["copy"];
  isOpen: boolean;
  opener: preact.RefObject<HTMLButtonElement | null>;
  close: () => void;
};

export function Invite({ code, name, copy, isOpen, opener, close }: Props) {
  const link = `${window.location.origin}/r/${code}`;
  const heading = name ? (
    <>
      Invite people to <bdi>{name}</bdi>
    </>
  ) : (
    "Invite people"
  );
  return (
    <Modal isOpen={isOpen} heading={heading} opener={opener} close={close}>
      <p>Scan this, or share the link. Nothing to install.</p>
      <QrCode text={link} label="QR code with the invite link" />
      <p class="room-code">{code}</p>
      <div class="choices">
        <button type="button" class="btn" onClick={close}>
          Close
        </button>
        <CopyLink link={link} copy={copy} look="main" />
      </div>
    </Modal>
  );
}
