import { CLOSED } from "@lmq/protocol/connection.ts";
import type { FromPage } from "@lmq/protocol/from-page.ts";
import type { LogLine } from "@lmq/protocol/log-line.ts";
import { roomScenes } from "./room-scenes.ts";
import { sleepingScenes } from "./sleeping-scenes.ts";

/** One state of a page: what the stand-in cloud answers, and what a person did to get there. */
export type Scene = {
  readonly id: string;
  readonly name: string;
  /** Answers by request, such as "GET /api/me". Anything else is answered 404. */
  readonly cloud: Readonly<Record<string, readonly [status: number, body?: object]>>;
  /** Codes this browser remembers, each with its room. */
  readonly remembered?: readonly (readonly [code: string, room: string, name?: string])[];
  /** Typed into the field with this label, before pressing. */
  readonly typed?: readonly [label: string, text: string];
  /** Answers from the first request that changes something on, over those of `cloud`. */
  readonly onceChanged?: Scene["cloud"];
  readonly press?: string; // a button's words, or its spoken name
  readonly after?: readonly string[]; // buttons pressed after that one
  readonly focus?: string; // the name of a button to hold the focus
  /** The room shows this as soon as the page connects, and its song pictures are real. */
  readonly view?: object;
  /** The same for a room that sleeps. */
  readonly sleeping?: object;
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

function signedIn(speakers: readonly object[], more: Scene["cloud"] = {}): Scene["cloud"] {
  return {
    "GET /api/me": [200, { name: "Robin Example" }],
    "GET /api/speakers": [200, { speakers }],
    ...more,
  };
}

function speaker(pairing: string, name: string | null, more: object = {}) {
  return { pairing, name, isWaiting: true, room: null, ...more };
}

const it = speaker("pairing-1", "IT");
const living = speaker("pairing-2", "Living room");
const unnamed = speaker("pairing-1", null);
const ownRoom = { isWaiting: false, room: { id: "room-1", code: "K7PX4M" } };
const itOpen = { ...it, ...ownRoom };
const itAsleep = { ...it, sleeping: { id: "room-1", code: "K7PX4M", turn: 2 } };
const livingOpen = { ...living, isWaiting: false, room: { id: "room-2", code: "GHJKMN" } };
const livingAsleep = { ...living, sleeping: { id: "room-2", code: "GHJKMN", turn: 2 } };
const oneAsleep = signedIn([itAsleep, livingOpen]);
const longName = "Phòng nghỉ tầng ba, cạnh cửa sổ lớn nhất";
const two = signedIn([it, living]);
const oneOpen = signedIn([itOpen, living]);
const lastRoom = [["K7PX4M", "room-1", "IT"]] as const;
const longLastRoom = [["K7PX4M", "room-1", "Phòng nghỉ tầng ba, cạnh cửa sổ lớn nhất"]] as const;
const lastUnnamed = [["K7PX4M", "room-1"]] as const;
const paired = { "POST /api/pair": [200, { pairing: "pairing-2" }] } as const;
const listing = (...speakers: object[]) => ({ "GET /api/speakers": [200, { speakers }] }) as const;

/** Every state of the speaker side of Home. */
const homeScenes: readonly Scene[] = [
  { id: "no-speaker", name: "No speaker yet", cloud: signedIn([]) },
  {
    id: "install-copied",
    name: "Install line copied",
    cloud: signedIn([]),
    press: "Copy",
    isHeld: true,
  },
  {
    id: "install-copy-refused",
    name: "Install line, copying refused",
    cloud: signedIn([]),
    press: "Copy",
    isCopyRefused: true,
  },
  {
    id: "wrong-pairing-code",
    name: "Wrong pairing code",
    cloud: signedIn([], { "POST /api/pair": [409, { refused: "wrong-code" }] }),
    typed: ["Pairing code", "H4TR9WQ3"],
    press: "Pair",
  },
  {
    id: "naming",
    name: "Just paired: name it",
    cloud: signedIn([], paired),
    onceChanged: listing(speaker("pairing-2", null)),
    typed: ["Pairing code", "H4TR9WQ3"],
    press: "Pair",
  },
  {
    id: "looking",
    name: "Looking for the speaker",
    cloud: signedIn([{ ...it, isWaiting: false }]),
    remembered: lastRoom,
    isHeld: true,
  },
  { id: "one", name: "One speaker", cloud: signedIn([it]), remembered: lastRoom },
  { id: "ready", name: "Two speakers, nothing playing", cloud: two, remembered: lastRoom },
  { id: "open", name: "Two speakers, one playing", cloud: oneOpen, remembered: lastRoom },
  {
    id: "swap",
    name: "Starting the other one",
    cloud: oneOpen,
    remembered: lastRoom,
    press: "Start Living room",
  },
  {
    id: "swap-failed",
    name: "The other room is asleep, this one did not start",
    cloud: signedIn([itOpen, living], {
      "POST /api/rooms": [409, { refused: "start-failed-after-sleep" }],
    }),
    onceChanged: listing(itAsleep, living),
    press: "Start Living room",
    after: ["Start Living room"],
  },
  { id: "home-sleeping", name: "One sleeps, one plays", cloud: oneAsleep, remembered: lastRoom },
  { id: "home-woken", name: "Woken, the other sleeps", cloud: signedIn([itOpen, livingAsleep]) },
  {
    id: "home-sleeping-menu",
    name: "The three dots of a sleeping speaker",
    cloud: oneAsleep,
    press: "More for IT",
  },
  { id: "home-wake-asked", name: "Waking while another plays", cloud: oneAsleep, press: "Wake IT" },
  {
    id: "home-unpair-sleeping",
    name: "Unpairing a sleeping speaker",
    cloud: oneAsleep,
    press: "More for IT",
    after: ["Unpair"],
  },
  {
    id: "home-two-sleeping",
    name: "Two sleeping rooms",
    cloud: signedIn([itAsleep, livingAsleep]),
  },
  {
    id: "home-sleeping-away",
    name: "Sleeping, not connected",
    cloud: signedIn([{ ...itAsleep, isWaiting: false }, living]),
  },
  {
    id: "home-sleeping-long",
    name: "A sleeping speaker with a name of 40 letters",
    cloud: signedIn([
      { ...itAsleep, name: longName },
      { ...livingOpen, name: "W".repeat(40) },
    ]),
  },
  {
    id: "home-wake-long",
    name: "Waking a speaker with a long name",
    cloud: signedIn([{ ...itAsleep, name: longName }, livingOpen]),
    press: `Wake ${longName}`,
  },
  {
    id: "menu",
    name: "The three dots",
    cloud: two,
    remembered: lastRoom,
    press: "More for IT",
  },
  {
    id: "rename",
    name: "Rename",
    cloud: two,
    remembered: lastRoom,
    press: "More for IT",
    after: ["Rename"],
  },
  {
    id: "name-refused",
    name: "Name not saved",
    cloud: signedIn([it, living], { "POST /api/name-speaker": [503] }),
    press: "More for IT",
    after: ["Rename", "Save"],
  },
  {
    id: "ask-unpair",
    name: "Unpair?",
    cloud: two,
    remembered: lastRoom,
    press: "More for IT",
    after: ["Unpair"],
  },
  {
    id: "offline",
    name: "A speaker is away",
    cloud: signedIn([{ ...it, isWaiting: false }, living]),
    remembered: lastRoom,
  },
  {
    id: "no-name",
    name: "A speaker without a name",
    cloud: signedIn([{ ...unnamed, ...ownRoom }]),
  },
  {
    id: "no-names",
    name: "Two speakers without a name",
    cloud: signedIn([{ ...unnamed, ...ownRoom }, speaker("pairing-2", null)]),
    press: "Start Speaker 2",
  },
  { id: "add", name: "Adding a speaker", cloud: two, press: "Add a speaker" },
  {
    id: "full",
    name: "Service full",
    cloud: signedIn([it, living], { "POST /api/rooms": [409, { refused: "service-full" }] }),
    remembered: lastRoom,
    press: "Start IT",
  },
  {
    id: "long-names",
    name: "Names of 40 letters",
    cloud: signedIn([
      { ...speaker("pairing-1", "W".repeat(40)), ...ownRoom },
      speaker("pairing-2", "Phòng nghỉ tầng ba, cạnh cửa sổ lớn nhất"),
      speaker("pairing-3", "🎸🥁🎹🎺🎻🎷🪗🎤🎧📻🔊🎶".repeat(2), { isWaiting: false }),
      speaker("pairing-4", "غرفة الاستراحة بجانب المطبخ"),
    ]),
  },
  {
    id: "long-name-switch",
    name: "Starting a speaker with a name of 40 letters",
    cloud: signedIn([itOpen, speaker("pairing-2", "W".repeat(40))]),
    press: `Start ${"W".repeat(40)}`,
  },
  {
    id: "long-name-switch-vietnamese",
    name: "Starting a speaker with a long Vietnamese name",
    cloud: signedIn([itOpen, speaker("pairing-2", "Phòng nghỉ tầng ba, cạnh cửa sổ lớn nhất")]),
    press: "Start Phòng nghỉ tầng ba, cạnh cửa sổ lớn nhất",
  },
  {
    id: "long-name-failed",
    name: "A name of 40 letters could not start",
    cloud: signedIn([itOpen, speaker("pairing-2", "W".repeat(40))], {
      "POST /api/rooms": [409, { refused: "start-failed-after-sleep" }],
    }),
    onceChanged: listing(it, speaker("pairing-2", "W".repeat(40))),
    press: `Start ${"W".repeat(40)}`,
    after: [`Start ${"W".repeat(40)}`],
  },
  {
    id: "long-name-asked",
    name: "A question about a name of 40 letters",
    cloud: signedIn([it, speaker("pairing-2", "W".repeat(40), ownRoom)]),
    press: "Start IT",
  },
];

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
  { id: "back-long", name: "Back to a long name", cloud: signedOut, remembered: longLastRoom },
  { id: "back-code", name: "Back to no name", cloud: signedOut, remembered: lastUnnamed },
  ...homeScenes,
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
  ...sleepingScenes,
];
