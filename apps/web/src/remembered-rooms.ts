import { parseMessage } from "@lmq/protocol/connection.ts";
import * as v from "valibot";

const key = "rooms";
const kept = 20;
// Code, room and the name it had. A room without a name, or saved before names, has only two.
const saved = v.array(v.tupleWithRest([v.string(), v.string()], v.string()));

export type LastRoom = { readonly code: string; readonly name: string | null };

export type RememberedRooms = {
  get(code: string): string | null;
  /** The one opened most recently. */
  last(): LastRoom | null;
  remember(code: string, room: string, name: string | null): void;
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
  const write = (rooms: v.InferOutput<typeof saved>) => {
    try {
      storage.setItem(key, JSON.stringify(rooms));
    } catch {
      // A full or closed storage only costs one more join.
    }
  };
  return {
    get: (code) => read().find(([other]) => other === plain(code))?.[1] ?? null,
    last: () => {
      const [newest] = read();
      return newest === undefined ? null : { code: newest[0], name: newest[2] ?? null };
    },
    remember: (code, room, name) => {
      const newest: [string, string, ...string[]] = [plain(code), room];
      if (name !== null) newest.push(name);
      write([newest, ...without(code)].slice(0, kept));
    },
    forget: (code) => write(without(code)),
    forgetRoom: (room) => write(read().filter(([, other]) => other !== room)),
    clear: () => storage.removeItem(key),
  };
}
