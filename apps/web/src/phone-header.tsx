import { useContext } from "preact/hooks";
import type { IconName } from "./icon.tsx";
import { Logo } from "./logo.tsx";
import { type Choice, Menu } from "./menu.tsx";
import { type BarProps, type Dialog, DialogOpener } from "./room-dialogs.tsx";

/** The way Home, the room's code and the menu, above a narrow page. */
export function PhoneHeader({ view }: BarProps) {
  return (
    <header class="phone">
      <Logo isLink />
      <span class="code">
        <span class="spoken">Room </span>
        {view.code}
      </span>
      <RoomMenu canEnd={view.actions.includes("end-room")} />
    </header>
  );
}

function RoomMenu({ canEnd }: { canEnd: boolean }) {
  const open = useContext(DialogOpener);
  const choice = (dialog: Dialog, icon: IconName, words: string): Choice => ({
    icon,
    words,
    opens: dialog,
    choose: (dots) => open(dialog, dots),
  });
  const choices = [choice("invite", "invite", "Invite people")];
  if (canEnd) choices.push(choice("end", "end", "End room"));
  return <Menu label="More" opens="invite end" choices={choices} />;
}
