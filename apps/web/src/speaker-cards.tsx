import type { Speaker } from "./api.ts";
import { Icon } from "./icon.tsx";
import { Menu } from "./menu.tsx";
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
                <span class="spoken">{called}: </span>
                {words}
              </p>
            </div>
            <div class="act">
              {each.room === null ? (
                <Start
                  visit={visit}
                  pairing={each.pairing}
                  called={called}
                  isQuiet={hasOpenRoom}
                  isOff={state !== "ready"}
                />
              ) : (
                <Open called={called} room={each.room.id} openRoom={openRoom} />
              )}
              <Menu
                label={`More for ${called}`}
                mark={each.pairing}
                choices={[
                  {
                    icon: "pencil",
                    words: "Rename",
                    choose: () => visit.change.askName(each.pairing),
                  },
                  {
                    icon: "unpair",
                    words: "Unpair",
                    choose: () => visit.change.askUnpair(each.pairing),
                  },
                ]}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The kind of dot and the words beside it. */
function stateOf({ name, isWaiting, room }: Speaker, isLooking: boolean): [string, string] {
  // Without a name, the code says which room it is.
  if (room !== null) return ["open", name === null ? `Room ${room.code}` : "Room open"];
  if (isWaiting) return ["ready", "Ready"];
  return isLooking ? ["looking", "Looking for it…"] : ["offline", "Not connected"];
}

type StartProps = {
  visit: HomeVisit;
  pairing: string;
  called: string;
  isQuiet: boolean; // another speaker's room is open
  isOff: boolean;
};

function Start({ visit, pairing, called, isQuiet, isOff }: StartProps) {
  return (
    <button
      type="button"
      class={`btn go ${isQuiet ? "quiet" : "main"}`}
      aria-label={`Start ${called}`}
      data-start={pairing}
      disabled={isOff}
      // Not `disabled` while busy, which would drop the focus.
      aria-disabled={visit.state.isBusy || undefined}
      {...onePress(() => void visit.starting.start(pairing))}
    >
      Start
    </button>
  );
}

type OpenProps = { called: string; room: string; openRoom: (room: string) => void };

function Open({ called, room, openRoom }: OpenProps) {
  return (
    <button
      type="button"
      class="btn main go"
      aria-label={`Open ${called}`}
      onClick={() => openRoom(room)}
    >
      Open
      <Icon name="arrow" />
    </button>
  );
}
