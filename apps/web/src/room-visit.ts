import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import type { SleepingView } from "@lmq/core/usecases/sleeping-view.ts";
import { createApi } from "./api.ts";
import type { Environment } from "./environment.ts";
import { type RememberedRooms, rememberedRooms } from "./remembered-rooms.ts";
import { RoomConnection } from "./room-connection.ts";

type Shown = Pick<RoomView | SleepingView, "code" | "name">;

/** A link or typed code leads here by its code; Start room by the room's ID. */
export type Target = { readonly code: string } | { readonly room: string };

export type VisitState =
  | { readonly phase: "joining" | "sign-in" }
  | { readonly phase: "refused"; readonly reason: string }
  | { readonly phase: "connected"; readonly connection: RoomConnection; readonly room: string };

/** One opening of a room: finds it, joins if needed, and keeps what the browser remembers. */
export class RoomVisit {
  readonly #environment: Environment;
  readonly #rooms: RememberedRooms;
  readonly #showCode: (code: string) => void;
  readonly #listeners = new Set<() => void>();
  #state: VisitState = { phase: "joining" };
  #code: string | null = null;
  #name: string | null | undefined; // as last remembered; undefined until the first view
  #isRemembered = false;
  #wasShown = false;
  #isClosed = false;

  constructor(environment: Environment, target: Target, showCode: (code: string) => void) {
    this.#environment = environment;
    this.#rooms = rememberedRooms(environment.storage);
    this.#showCode = showCode;
    if ("room" in target) {
      this.#connect(target.room);
      return;
    }
    this.#code = target.code;
    const room = this.#rooms.get(target.code);
    this.#isRemembered = room !== null;
    if (room === null) void this.join();
    else this.#connect(room);
  }

  get state(): VisitState {
    return this.#state;
  }

  /** Unknown until a room opened by ID has shown itself. */
  get code(): string | null {
    return this.#code;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async join(): Promise<void> {
    const code = this.#code;
    if (code === null) return;
    this.#set({ phase: "joining" });
    const reply = await createApi(this.#environment.fetch).join(code);
    if (this.#isClosed) return;
    if (reply.ok) {
      this.#rooms.remember(code, reply.value.room, null); // its first view tells the name
      this.#connect(reply.value.room);
    } else if (reply.reason === "signed-out") this.#set({ phase: "sign-in" });
    else this.#set({ phase: "refused", reason: reply.reason });
  }

  wake(): void {
    if (this.#state.phase === "connected") this.#state.connection.wake();
  }

  /** The session is over. Unlike signing out, the rooms stay remembered. */
  askToSignIn(): void {
    this.close();
    this.#set({ phase: "sign-in" });
  }

  signOut(): void {
    this.close();
    this.#rooms.clear();
    this.#set({ phase: "sign-in" });
  }

  close(): void {
    this.#isClosed = true;
    if (this.#state.phase === "connected") this.#state.connection.close();
  }

  #connect(room: string): void {
    const { fetch, openSocket, later, now, random } = this.#environment;
    const connection = new RoomConnection({
      openSocket: (deliberate, events) => openSocket(room, deliberate && !this.#wasShown, events),
      isSignedOut: async () => {
        const reply = await createApi(fetch).me();
        return !reply.ok && reply.reason === "signed-out";
      },
      later,
      now,
      random,
    });
    connection.onChange(() => this.#follow(connection, room));
    this.#set({ phase: "connected", connection, room });
  }

  #follow(connection: RoomConnection, room: string): void {
    const { status, view, sleeping } = connection.state;
    // A sleeping room is one that was shown, like an open one.
    const shown = view ?? sleeping;
    if (shown !== null && !this.#wasShown) {
      this.#wasShown = true;
      this.#code = shown.code;
      this.#showCode(shown.code);
    }
    if (shown !== null && status !== "ended") this.#rememberName(shown, room);
    // Opened by ID and ended before its first view, so only the ID can name it.
    if (status === "ended" && this.#code === null) this.#rooms.forgetRoom(room);
    const isGone = status === "ended" || status === "not-a-member";
    if (isGone && this.#code !== null) {
      // A remembered room may be an old one. A room seen ending is not one to join again.
      const isStale = this.#isRemembered && (status === "not-a-member" || shown === null);
      if (isStale || status === "ended") this.#rooms.forget(this.#code);
      if (isStale) {
        this.#isRemembered = false;
        void this.join();
        return;
      }
    }
    this.#changed();
  }

  /** Home offers the way back by name, also after a new one. */
  #rememberName({ code, name = null }: Shown, room: string): void {
    if (name === this.#name) return;
    this.#name = name;
    this.#rooms.remember(code, room, name);
  }

  #set(state: VisitState): void {
    this.#state = state;
    this.#changed();
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}
