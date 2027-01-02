import type { SleepingView } from "@lmq/core/usecases/sleeping-view.ts";
import { useRef, useState } from "preact/hooks";
import { EndRoom } from "./end-room.tsx";
import type { Environment } from "./environment.ts";
import { Icon } from "./icon.tsx";
import { OnePanel } from "./one-panel.tsx";
import { onePress } from "./one-press.ts";
import type { RoomConnection } from "./room-connection.ts";
import { useWaking } from "./room-waking.ts";
import { SwitchQuestion } from "./speaker-questions.tsx";
import { dayOf } from "./time-of-day.ts";
import { useSongColour } from "./use-song-colour.ts";

type Props = {
  connection: RoomConnection;
  sleeping: SleepingView;
  room: string;
  environment: Environment;
  signIn: () => void;
};

export function Moon() {
  return (
    <div class="moon">
      <Icon name="moon" />
    </div>
  );
}

/** The page of a sleeping room: one panel, which is live like the room. */
export function SleepingRoom(props: Props) {
  const { sleeping, environment } = props;
  useSongColour(environment, null);
  const { code, name, role, owner } = sleeping;
  return (
    <OnePanel
      heading={<>{name === null ? `Room ${code}` : <bdi>{name}</bdi>} is sleeping</>}
      art={<Moon />}
      hasHome={false}
    >
      <p class="lead">{kept(sleeping)}</p>
      {role !== "owner" && (
        <p class="lead">
          Ask <bdi>{owner}</bdi> to wake it.
        </p>
      )}
      {role === "owner" && <OwnersChoices {...props} />}
    </OnePanel>
  );
}

function kept({ songs, keptUntil }: SleepingView): string {
  const until = `kept until ${dayOf(keptUntil)}.`;
  if (songs === 0) return `The room is ${until}`;
  return songs === 1 ? `1 song is ${until}` : `${songs} songs are ${until}`;
}

function OwnersChoices({ connection, sleeping, room, environment, signIn }: Props) {
  const waking = useWaking({ environment, room, sleeping, signIn });
  const wakeButton = useRef<HTMLButtonElement>(null);
  const endButton = useRef<HTMLButtonElement>(null);
  // Of which sleep it was asked, so that a later one does not find it open.
  const [endAsked, setEndAsked] = useState<number | null>(null);
  const { turn } = sleeping;
  return (
    <>
      {waking.problem !== null && (
        <p class="lead" role="alert">
          {waking.problem}
        </p>
      )}
      <div class="go-row">
        <button
          type="button"
          class="btn main"
          ref={wakeButton}
          // Not `disabled` while busy, which would drop the focus.
          aria-disabled={waking.isBusy || undefined}
          {...onePress(waking.wake)}
        >
          Wake room
        </button>
        <button type="button" class="btn plain" ref={endButton} onClick={() => setEndAsked(turn)}>
          End room
        </button>
      </div>
      <SwitchQuestion
        question={waking.question}
        isBusy={waking.isBusy}
        agree={waking.agree}
        cancel={waking.cancel}
        opener={wakeButton}
      />
      <EndRoom
        connection={connection}
        turn={turn}
        isAsleep
        isOpen={endAsked === turn}
        opener={endButton}
        close={() => setEndAsked(null)}
      />
    </>
  );
}
