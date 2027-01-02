import { useContext } from "preact/hooks";
import type { IconName } from "./icon.tsx";
import { Logo } from "./logo.tsx";
import { type Choice, Menu } from "./menu.tsx";
import { type BarProps, type Dialog, DialogOpener } from "./room-dialogs.tsx";

/** The way Home, the room's name or code and the menu, above a narrow page. */
export function PhoneHeader({ view }: BarProps) {
  return (
    <header class="phone">
      <Logo isLink />
      <span class={view.name ? "name" : "code"}>
        <span class="spoken">Room </span>
        {/* Its own direction, so that "…" takes the end of the name in any writing. */}
        <span class="said" dir="auto">
          {view.name || view.code}
        </span>
      </span>
      <RoomMenu canRename={view.speaker != null} canEnd={view.actions.includes("end-room")} />
    </header>
  );
}

function RoomMenu({ canRename, canEnd }: { canRename: boolean; canEnd: boolean }) {
  const open = useContext(DialogOpener);
  const choice = (dialog: Dialog, icon: IconName, words: string): Choice => ({
    icon,
    words,
    opens: dialog,
    choose: (dots) => open(dialog, dots),
  });
  const choices = [choice("invite", "invite", "Invite people")];
  if (canRename) choices.push(choice("name", "pencil", "Rename"));
  if (canEnd) choices.push(choice("end", "end", "End room"));
  return <Menu label="More" opens="invite name end" choices={choices} />;
}
