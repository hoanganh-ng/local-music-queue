import type { Speaker } from "./api.ts";
import { Icon } from "./icon.tsx";
import { type Choice, Menu } from "./menu.tsx";
import { onePress } from "./one-press.ts";
import { calledOnHome } from "./speaker.ts";
import type { HomeVisit } from "./use-home.ts";

type Props = {
  visit: HomeVisit;
  speakers: readonly Speaker[];
  isLooking: boolean;
  openRoom: (room: string) => void;
};

/** One card for each speaker: its name, what it is doing, one button and the three dots. */
export function SpeakerCards({ visit, speakers, isLooking, openRoom }: Props) {
  const hasOpenRoom = speakers.some((each) => each.room !== null);
  return (
    <ul class="cards">
      {speakers.map((each) => {
        const called = calledOnHome(speakers, each.pairing);
        const [state, words] = stateOf(each, isLooking);
        return (
          <li class="card" key={each.pairing}>
            <div class="what">
              <b>
                <bdi>{called}</bdi>
              </b>
              <p class={`state is-${state}`} role="status">
                {state === "sleeping" && <Icon name="moon" />}
                <span class="spoken">{called}: </span>
                {words}
              </p>
            </div>
            <div class="act">
              <CardButton
                visit={visit}
                speaker={each}
                called={called}
                isQuiet={hasOpenRoom}
                openRoom={openRoom}
              />
              <Menu
                label={`More for ${called}`}
                mark={each.pairing}
                choices={choicesFor(visit, each, openRoom)}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function choicesFor(visit: HomeVisit, speaker: Speaker, openRoom: Props["openRoom"]): Choice[] {
  const { pairing, sleeping } = speaker;
  // Opens its page, which starts nothing, also while the speaker is away.
  const view: Choice[] = sleeping
    ? [{ icon: "arrow", words: "View room", choose: () => openRoom(sleeping.id) }]
    : [];
  return [
    ...view,
    { icon: "pencil", words: "Rename", choose: () => visit.change.askName(pairing) },
    { icon: "unpair", words: "Unpair", choose: () => visit.change.askUnpair(pairing) },
  ];
}

/** The kind of sign and the words beside it. */
function stateOf(speaker: Speaker, isLooking: boolean): [string, string] {
  const { name, isWaiting, room, sleeping } = speaker;
  // Without a name, the code says which room it is.
  if (room !== null) return ["open", name === null ? `Room ${room.code}` : "Room open"];
  // Its card still says why Wake is off.
  if (sleeping !== null) {
    return ["sleeping", isWaiting || isLooking ? "Sleeping" : "Sleeping, not connected"];
  }
  if (isWaiting) return ["ready", "Ready"];
  return isLooking ? ["looking", "Looking for it…"] : ["offline", "Not connected"];
}

type CardButtonProps = {
  visit: HomeVisit;
  speaker: Speaker;
  called: string;
  isQuiet: boolean; // another speaker's room is open
  openRoom: Props["openRoom"];
};

/** One element for Open, Wake and Start, so that a focus on it stays when its word changes. */
function CardButton({ visit, speaker, called, isQuiet, openRoom }: CardButtonProps) {
  const { pairing, room, sleeping, isWaiting } = speaker;
  const word = room ? "Open" : sleeping ? "Wake" : "Start";
  const press = room
    ? { onClick: () => openRoom(room.id) }
    : onePress(() => void visit.starting.start(pairing));
  return (
    <button
      type="button"
      class={room ? "btn main go" : `btn go ${isQuiet ? "quiet" : "main"}`}
      aria-label={`${word} ${called}`}
      // Where a closing question gives the focus back.
      data-start={pairing}
      disabled={!room && !isWaiting}
      // Not `disabled` while busy, which would drop the focus.
      aria-disabled={(!room && visit.state.isBusy) || undefined}
      {...press}
    >
      {word}
      {room && <Icon name="arrow" />}
    </button>
  );
}
