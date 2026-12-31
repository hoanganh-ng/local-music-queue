export type SessionChannel = {
  announceSignOut(): void;
  onSignedOut(listener: () => void): () => void;
  close(): void;
};

const message = "signed-out";

/** Tells this browser's other tabs that the person signed out. */
export function openSessionChannel(): SessionChannel {
  const channel = new BroadcastChannel("session");
  return {
    announceSignOut: () => channel.postMessage(message),
    onSignedOut: (listener) => {
      const hear = (event: MessageEvent) => {
        if (event.data === message) listener();
      };
      channel.addEventListener("message", hear);
      return () => channel.removeEventListener("message", hear);
    },
    close: () => channel.close(),
  };
}
