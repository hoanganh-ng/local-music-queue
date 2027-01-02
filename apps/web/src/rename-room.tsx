import { useState } from "preact/hooks";
import { createApi, type Fetch } from "./api.ts";
import { NameWindow } from "./name-window.tsx";
import { wordsFor } from "./wording.ts";

type Props = {
  speaker: string;
  name: string | null;
  fetch: Fetch;
  isOpen: boolean;
  opener: preact.RefObject<HTMLButtonElement | null>;
  close: () => void;
};

/** The owner's new name for the speaker. The room then tells it to everyone, the owner too. */
export function RenameRoom({ speaker, name, fetch, isOpen, opener, close }: Props) {
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (typed: string) => {
    setBusy(true);
    setError(null);
    const reply = await createApi(fetch).nameSpeaker({ pairing: speaker, name: typed });
    setBusy(false);
    if (reply.ok) close();
    else setError(wordsFor(reply.reason));
  };

  return (
    <NameWindow
      isOpen={isOpen}
      name={name ?? ""}
      leave="Cancel"
      isBusy={isBusy}
      error={error}
      opener={opener}
      save={(typed) => void save(typed)}
      close={() => {
        setError(null);
        close();
      }}
    />
  );
}
