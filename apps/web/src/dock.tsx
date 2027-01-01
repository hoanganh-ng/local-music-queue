import { useContext } from "preact/hooks";
import { Icon, type IconName } from "./icon.tsx";
import { Logo } from "./logo.tsx";
import { type BarProps, type Dialog, DialogOpener } from "./room-dialogs.tsx";

/** The way Home, inviting and ending the room, on the left edge of a wide window. */
export function Dock({ view }: BarProps) {
  return (
    <nav class="dock" aria-label="Room">
      <Logo isLink />
      <DockButton dialog="invite" icon="invite" words="Invite" />
      {view.actions.includes("end-room") && <DockButton dialog="end" icon="end" words="End room" />}
    </nav>
  );
}

/** Its words show when the dock opens, so it needs no tooltip. */
function DockButton({ dialog, icon, words }: { dialog: Dialog; icon: IconName; words: string }) {
  const open = useContext(DialogOpener);
  return (
    <button
      type="button"
      class="btn plain"
      aria-label={words}
      data-opens={dialog}
      onClick={(event) => open(dialog, event.currentTarget)}
    >
      <Icon name={icon} />
      {/* The name says the words already, so the ones to be seen are not read. */}
      <span aria-hidden="true">{words}</span>
    </button>
  );
}
