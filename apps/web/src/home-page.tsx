import type { Environment } from "./environment.ts";
import { type CodeRefusal, JoinPanel } from "./join-panel.tsx";
import { Logo } from "./logo.tsx";
import { rememberedRooms } from "./remembered-rooms.ts";
import type { Target } from "./room-visit.ts";
import { SpeakerPanel } from "./speaker-panel.tsx";
import { useHome } from "./use-home.ts";
import { useSongColour } from "./use-song-colour.ts";

type Props = {
  environment: Environment;
  open: (target: Target) => void;
  refusal: CodeRefusal | null;
};

export function HomePage({ environment, open, refusal }: Props) {
  const visit = useHome(environment, open);
  // Home has no song. Without this, the colour of a room's song stays after leaving it.
  useSongColour(environment, null);
  const { account } = visit.state;
  const speakers = account.phase === "signed-in" ? account.speakers : [];
  const last = rememberedRooms(environment.storage).last();
  // The speaker panel already offers the person's own room, open or sleeping.
  const isOwnRoom = speakers.some((each) => (each.room ?? each.sleeping)?.code === last?.code);

  return (
    <div class="home">
      <header>
        <Logo isLink />
        {account.phase === "signed-in" && (
          <>
            <span class="who">Signed in as {account.name}</span>
            <button
              type="button"
              class="btn plain"
              disabled={visit.state.isBusy}
              onClick={() => void visit.signOut()}
            >
              Sign out
            </button>
          </>
        )}
      </header>
      <main>
        <JoinPanel
          last={isOwnRoom ? null : last}
          refusal={refusal}
          join={(code) => open({ code })}
        />
        <SpeakerPanel
          environment={environment}
          visit={visit}
          hasFailedSignIn={window.location.search.includes("sign-in=failed")}
          openRoom={(room) => open({ room })}
        />
      </main>
    </div>
  );
}
