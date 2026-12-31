import { useEffect, useMemo, useState } from "preact/hooks";
import { type Api, createApi } from "./api.ts";
import type { Environment } from "./environment.ts";
import { rememberedRooms } from "./remembered-rooms.ts";
import type { Target } from "./room-visit.ts";
import { SignIn } from "./sign-in.tsx";
import { submitted } from "./submitted.ts";
import { wordsFor } from "./wording.ts";

type Account =
  "loading" | "signed-out" | "unknown" | { readonly name: string; readonly isPaired: boolean };

type Props = { environment: Environment; open: (target: Target) => void };

export function HomePage({ environment, open }: Props) {
  const api = useMemo(() => createApi(environment.fetch), [environment]);
  const home = useHome(environment, api, open);
  const { account, message } = home;
  const hasFailedSignIn = window.location.search.includes("sign-in=failed");

  return (
    <main>
      <h1>Music queue</h1>
      <p role="status">{message || (hasFailedSignIn ? "Sign-in failed. Try again." : "")}</p>
      {account === "loading" && <p>Loading…</p>}
      {account === "signed-out" && <SignIn returnPath="/" />}
      {account === "unknown" && (
        <button type="button" onClick={home.load}>
          Try again
        </button>
      )}
      {typeof account === "object" && (
        <>
          <p>Signed in as {account.name}</p>
          <button type="button" onClick={home.signOut}>
            Sign out
          </button>
          {account.isPaired ? (
            <section>
              <h2>Your speaker</h2>
              <button type="button" disabled={home.isBusy} onClick={home.start}>
                Start room
              </button>
            </section>
          ) : (
            <CodeForm
              heading="Pair a player"
              label="Pairing code"
              action="Pair player"
              isBusy={home.isBusy}
              send={home.pair}
            />
          )}
        </>
      )}
      <CodeForm
        heading="Join a room"
        label="Room code"
        action="Join"
        isBusy={false}
        send={(code) => open({ code: code.toUpperCase() })}
      />
    </main>
  );
}

function useHome(environment: Environment, api: Api, open: Props["open"]) {
  const [account, setAccount] = useState<Account>("loading");
  const [message, setMessage] = useState("");
  const [isBusy, setBusy] = useState(false);

  const refused = (reason: string) => {
    if (reason === "signed-out") setAccount("signed-out");
    else setMessage(wordsFor(reason));
  };
  const load = async () => {
    const me = await api.me();
    const speaker = me.ok ? await api.speaker() : me;
    if (me.ok && speaker.ok) {
      setAccount({ name: me.value.name, isPaired: speaker.value.isPaired });
      return;
    }
    const reason = speaker.ok ? "try-again" : speaker.reason;
    setAccount(reason === "signed-out" ? "signed-out" : "unknown");
    if (reason !== "signed-out") setMessage(wordsFor(reason));
  };
  const act = async (run: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    await run();
    setBusy(false);
  };
  useEffect(() => {
    void load();
    return environment.channel.onSignedOut(() => {
      rememberedRooms(environment.storage).clear();
      setAccount("signed-out");
    });
  }, [environment]);

  return {
    account,
    message,
    isBusy,
    load: () => act(load),
    pair: (code: string) =>
      act(async () => {
        const reply = await api.pair(code);
        if (!reply.ok) {
          // The answer to an earlier try may have been lost after it had paired the player.
          const speaker = await api.speaker();
          if (!speaker.ok || !speaker.value.isPaired) return refused(reply.reason);
        }
        await load();
        setMessage("Player paired.");
      }),
    start: () =>
      act(async () => {
        const reply = await api.start();
        if (reply.ok) open({ room: reply.value.room });
        else refused(reply.reason);
      }),
    signOut: () =>
      act(async () => {
        // The other tabs stop first, so that none acts for a person who has left.
        environment.channel.announceSignOut();
        rememberedRooms(environment.storage).clear();
        const reply = await api.signOut();
        if (reply.ok) setAccount("signed-out");
        else refused(reply.reason);
      }),
  };
}

type CodeFormProps = {
  heading: string;
  label: string;
  action: string;
  isBusy: boolean;
  send: (code: string) => void;
};

function CodeForm({ heading, label, action, isBusy, send }: CodeFormProps) {
  return (
    <section>
      <h2>{heading}</h2>
      <form
        onSubmit={(event) => {
          const code = submitted(event);
          if (code !== "") send(code);
        }}
      >
        <label>
          {label} <input autocomplete="off" required />
        </label>{" "}
        <button type="submit" disabled={isBusy}>
          {action}
        </button>
      </form>
    </section>
  );
}
