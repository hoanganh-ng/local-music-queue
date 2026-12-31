/** One state of a page: what the stand-in cloud answers, and what a person did to get there. */
export type Scene = {
  readonly id: string;
  readonly name: string;
  /** Answers by request, such as "GET /api/me". Anything else is answered 404. */
  readonly cloud: Readonly<Record<string, readonly [status: number, body?: object]>>;
  /** Codes this browser remembers, each with its room. */
  readonly remembered?: readonly (readonly [code: string, room: string])[];
  /** Typed into the field with this label, before pressing. */
  readonly typed?: readonly [label: string, text: string];
  readonly press?: string; // a button's words
  /** Timers never fire, so a state that passes by itself stays to be looked at. */
  readonly isHeld?: boolean;
};

const signedOut: Scene["cloud"] = { "GET /api/me": [401] };

function signedIn(speaker: object, more: Scene["cloud"] = {}): Scene["cloud"] {
  return {
    "GET /api/me": [200, { name: "Robin Example" }],
    "GET /api/speaker": [200, speaker],
    ...more,
  };
}

const ready = { isPaired: true, isWaiting: true, room: null };
const away = { isPaired: true, isWaiting: false, room: null };
const unpaired = { isPaired: false, isWaiting: false, room: null };
const lastRoom = [["K7PX4M", "room-1"]] as const;

export const scenes: readonly Scene[] = [
  { id: "signed-out", name: "Signed out", cloud: signedOut },
  { id: "coming-back", name: "Coming back", cloud: signedOut, remembered: lastRoom },
  { id: "no-speaker", name: "No speaker yet", cloud: signedIn(unpaired) },
  {
    id: "wrong-pairing-code",
    name: "Wrong pairing code",
    cloud: signedIn(unpaired, { "POST /api/pair": [409, { refused: "wrong-code" }] }),
    typed: ["Pairing code", "H4TR9WQ3"],
    press: "Pair",
  },
  {
    id: "looking",
    name: "Looking for the speaker",
    cloud: signedIn(away),
    remembered: lastRoom,
    isHeld: true,
  },
  { id: "ready", name: "Speaker ready", cloud: signedIn(ready), remembered: lastRoom },
  { id: "offline", name: "Speaker offline", cloud: signedIn(away), remembered: lastRoom },
  {
    id: "open",
    name: "Own room open",
    cloud: signedIn({ ...away, room: { id: "room-1", code: "K7PX4M" } }),
    remembered: lastRoom,
  },
  {
    id: "full",
    name: "Service full",
    cloud: signedIn(ready, { "POST /api/rooms": [409, { refused: "service-full" }] }),
    remembered: lastRoom,
    press: "Start room",
  },
];
