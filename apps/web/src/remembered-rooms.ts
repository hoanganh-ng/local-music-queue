import { parseMessage } from "@lmq/protocol/connection.ts";
import * as v from "valibot";

const key = "rooms";
const kept = 20;
const saved = v.array(v.tuple([v.string(), v.string()]));

export type RememberedRooms = {
  get(code: string): string | null;
  /** The code opened most recently. */
  last(): string | null;
  remember(code: string, room: string): void;
  forget(code: string): void;
  /** For a room whose code is not known. */
  forgetRoom(room: string): void;
  clear(): void;
};

/** Which room a code led to, so opening its link again connects without joining. */
export function rememberedRooms(storage: Storage): RememberedRooms {
  // Typed codes may have other letter case or spaces than the room's own.
  const plain = (code: string) => code.replace(/[\s-]/g, "").toUpperCase();
  const read = () => parseMessage(saved, storage.getItem(key) ?? "[]") ?? [];
  const without = (code: string) => read().filter(([other]) => other !== plain(code));
  const write = (rooms: readonly (readonly [string, string])[]) => {
    try {
      storage.setItem(key, JSON.stringify(rooms));
    } catch {
      // A full or closed storage only costs one more join.
    }
  };
  return {
    get: (code) => read().find(([other]) => other === plain(code))?.[1] ?? null,
    last: () => read()[0]?.[0] ?? null,
    remember: (code, room) =>
      write([[plain(code), room] as const, ...without(code)].slice(0, kept)),
    forget: (code) => write(without(code)),
    forgetRoom: (room) => write(read().filter(([, other]) => other !== room)),
    clear: () => storage.removeItem(key),
  };
}
