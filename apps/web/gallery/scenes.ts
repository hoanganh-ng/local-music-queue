import { CLOSED } from "@lmq/protocol/connection.ts";
import type { FromPage } from "@lmq/protocol/from-page.ts";
import type { LogLine } from "@lmq/protocol/log-line.ts";
import { roomScenes } from "./room-scenes.ts";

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
  readonly after?: readonly string[]; // buttons pressed after that one
  readonly focus?: string; // the name of a button to hold the focus
  /** The room shows this as soon as the page connects, and its song pictures are real. */
  readonly view?: object;
  /** What the room answers to each message from the page. */
  readonly heard?: (sent: FromPage) => readonly object[];
  /** The room's whole log, oldest first. Its newest lines follow the view, and older on request. */
  readonly log?: readonly LogLine[];
  /** Told after the log's first list, so that it is news. */
  readonly news?: readonly LogLine[];
  /** How far down a phone's page is scrolled. */
  readonly scrolled?: number;
  readonly drops?: boolean; // the connection is lost after the view
  readonly path?: string; // the address opened, "/" if none
  readonly userAgent?: string; // an ordinary desktop browser if none
  /** The room closes every connection with this code. Without it, none ever opens. */
  readonly closes?: number;
  readonly isCopyRefused?: boolean;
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

const ready = { isPaired: true, isWaiting: true, room: null, pairing: "pairing-1" };
const away = { ...ready, isWaiting: false };
const unpaired = { isPaired: false, isWaiting: false, room: null, pairing: null };
const lastRoom = [["K7PX4M", "room-1"]] as const;

const invite = "/r/K7PX4M";
const inTelegram =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Telegram-Android/11.2.0";

function joining(status: number, body: object): Scene["cloud"] {
  return { "POST /api/join": [status, body] };
}
const joined = joining(200, { room: "room-1" });

export const scenes: readonly Scene[] = [
  { id: "signed-out", name: "Signed out", cloud: signedOut },
  { id: "coming-back", name: "Coming back", cloud: signedOut, remembered: lastRoom },
  { id: "no-speaker", name: "No speaker yet", cloud: signedIn(unpaired) },
  {
    id: "install-copied",
    name: "Install line copied",
    cloud: signedIn(unpaired),
    press: "Copy",
    isHeld: true,
  },
  {
    id: "install-copy-refused",
    name: "Install line, copying refused",
    cloud: signedIn(unpaired),
    press: "Copy",
    isCopyRefused: true,
  },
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
  {
    id: "ask-another-speaker",
    name: "Use another speaker?",
    cloud: signedIn(ready),
    remembered: lastRoom,
    press: "Use another speaker",
  },
  {
    id: "ask-unpair",
    name: "Unpair this speaker?",
    cloud: signedIn(ready),
    remembered: lastRoom,
    press: "Unpair",
  },
  {
    id: "another-speaker",
    name: "Connecting another speaker",
    cloud: signedIn(ready),
    remembered: lastRoom,
    press: "Use another speaker",
    after: ["Continue"],
  },
  {
    id: "another-speaker-wrong-code",
    name: "Another speaker, wrong code",
    cloud: signedIn(ready, { "POST /api/replace-player": [409, { refused: "wrong-code" }] }),
    remembered: lastRoom,
    typed: ["Pairing code", "H4TR9WQ3"],
    press: "Use another speaker",
    after: ["Continue", "Pair"],
  },
  {
    id: "wrong-code",
    name: "Wrong room code",
    cloud: { ...signedOut, ...joining(409, { refused: "no-such-room" }) },
    path: "/r/K7PX4N",
  },
  { id: "invite", name: "Invite link", cloud: joining(401, {}), path: invite },
  {
    id: "chat-app",
    name: "Invite link in a chat app",
    cloud: joining(401, {}),
    path: invite,
    userAgent: inTelegram,
  },
  { id: "chat-app-home", name: "Home in a chat app", cloud: signedOut, userAgent: inTelegram },
  { id: "connecting", name: "Connecting", cloud: joined, path: invite },
  { id: "ended", name: "Room ended", cloud: joined, path: invite, closes: CLOSED.roomEnded },
  {
    id: "not-a-member",
    name: "Not in this room",
    cloud: joined,
    path: invite,
    closes: CLOSED.notAMember,
  },
  {
    id: "connection-problem",
    name: "Connection problem",
    cloud: joining(503, { refused: "try-again" }),
    path: invite,
  },
  ...roomScenes,
];
