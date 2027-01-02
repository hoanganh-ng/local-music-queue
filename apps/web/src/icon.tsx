export type IconName =
  | "search"
  | "alert"
  | "arrow"
  | "google"
  | "invite"
  | "end"
  | "add"
  | "done"
  | "close"
  | "up"
  | "down"
  | "play"
  | "pause"
  | "skip"
  | "sound"
  | "auto"
  | "stop"
  | "dots"
  | "pencil"
  | "unpair"
  | "queue"
  | "chat"
  | "moon";

/** Always beside words or inside a labelled button, so screen readers skip it. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      class={
        name === "google" ? "icon" : solid.has(name) ? "icon is-line is-solid" : "icon is-line"
      }
      viewBox={name === "google" ? "0 0 48 48" : "0 0 24 24"}
      aria-hidden="true"
    >
      {shapes[name]}
    </svg>
  );
}

const solid: ReadonlySet<IconName> = new Set(["play", "skip"]);

// Google's mark keeps Google's own colours in light and dark.
const shapes: Record<IconName, preact.ComponentChildren> = {
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-4.5-4.5" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.4v.01" />
    </>
  ),
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  invite: (
    <>
      <circle cx="10" cy="8" r="3.6" />
      <path d="M3.5 19.5c.6-3.6 3.2-5.5 6.5-5.5 1.6 0 3 .4 4.1 1.3M18 13.5v6M15 16.5h6" />
    </>
  ),
  end: <path d="M12 4v8M7.3 6.8a7.2 7.2 0 109.4 0" />,
  add: <path d="M12 5v14M5 12h14" />,
  done: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  play: <path d="M8 5v14l11-7z" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="4" />,
  skip: <path d="M5 5v14l10-7zM19 5v14" />,
  sound: <path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 010 6" />,
  auto: (
    <path d="M12 12c-2-2.7-3.9-4-6-4a4 4 0 000 8c2.1 0 4-1.3 6-4 2-2.7 3.9-4 6-4a4 4 0 010 8c-2.1 0-4-1.3-6-4z" />
  ),
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2" />,
  dots: <path d="M12 5.5v.01M12 12v.01M12 18.5v.01" stroke-width="4" />,
  pencil: <path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 013 3L8 18.7zM14.5 6l3.5 3.5" />,
  unpair: (
    <path d="M9.5 14.5l-2 2a3.2 3.2 0 01-4.5-4.5l3-3M14.5 9.5l2-2a3.2 3.2 0 014.5 4.5l-3 3M4 4l16 16" />
  ),
  queue: (
    <>
      <path d="M4 7h10M4 12h7M4 17h7M19 7v8.5" />
      <circle cx="16.8" cy="16.2" r="2.2" />
    </>
  ),
  chat: (
    <path d="M5 5.5h14a2 2 0 012 2v7a2 2 0 01-2 2h-7.5L7 20.5v-4H5a2 2 0 01-2-2v-7a2 2 0 012-2z" />
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />,
  google: (
    <>
      <path
        fill="#4285F4"
        d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8a10 10 0 01-4.4 6.6v5.5h7.1c4.2-3.8 6.6-9.5 6.6-16.1z"
      />
      <path
        fill="#34A853"
        d="M24 46c6 0 11-2 14.5-5.4l-7.1-5.5a13.2 13.2 0 01-19.6-6.9H4.5v5.7A22 22 0 0024 46z"
      />
      <path fill="#FBBC05" d="M11.8 28.2a13 13 0 010-8.4v-5.7H4.5a22 22 0 000 19.8z" />
      <path
        fill="#EA4335"
        d="M24 10.7c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3A22 22 0 004.5 14.1l7.3 5.7A13 13 0 0124 10.7z"
      />
    </>
  ),
};
