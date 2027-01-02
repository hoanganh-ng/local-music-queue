// The page of a sleeping room, in the states of its mockup.
import type { Scene } from "./scenes.ts";

const keptUntil = Date.UTC(2027, 1, 1, 12);
const mine = {
  code: "K7PX4M",
  name: "IT" as string | null,
  speaker: "pairing-1" as string | null,
  role: "owner",
  owner: "Robin",
  turn: 2,
  songs: 4,
  keptUntil,
};
const theirs = { ...mine, role: "guest", speaker: null };
const joined = { "POST /api/join": [200, { room: "room-1" }] } as const;
const ownRoom = { id: "room-2", code: "GHJKMN", turn: 1 };
const speakers = [
  { pairing: "pairing-1", name: "IT", isWaiting: true, room: null },
  { pairing: "pairing-2", name: "Living room", isWaiting: false, room: ownRoom },
];
const otherOpen = {
  ...joined,
  "POST /api/rooms": [409, { refused: "other-room-open" }],
  "GET /api/speakers": [200, { speakers }],
} as const;
const full = { ...joined, "POST /api/rooms": [409, { refused: "service-full" }] } as const;

type Room = Partial<Omit<Scene, "id" | "name" | "sleeping">>;

function asleep(id: string, name: string, sleeping: object, more: Room = {}): Scene {
  return { id, name, sleeping, cloud: joined, path: "/r/K7PX4M", isHeld: true, ...more };
}

const longName = "Phòng nghỉ tầng ba, cạnh cửa sổ lớn nhất";

export const sleepingScenes: readonly Scene[] = [
  asleep("sleep-mine", "Sleeping room, owner", mine),
  asleep("sleep-theirs", "Sleeping room, someone else", theirs),
  asleep("sleep-unnamed", "Sleeping room, no name, no songs", { ...theirs, name: null, songs: 0 }),
  asleep("sleep-long", "Sleeping room, long name", { ...mine, name: longName, songs: 1 }),
  asleep("sleep-end", "Sleeping room, ending it", mine, { press: "End room" }),
  asleep("sleep-back", "Sleeping room, waking with another room open", mine, {
    cloud: otherOpen,
    press: "Wake room",
  }),
  asleep("sleep-refused", "Sleeping room, waking refused", mine, {
    cloud: full,
    press: "Wake room",
  }),
  {
    id: "sleep-stranger",
    name: "Sleeping room, someone never in it",
    cloud: { "POST /api/join": [409, { refused: "room-sleeping" }] },
    path: "/r/K7PX4M",
  },
];
