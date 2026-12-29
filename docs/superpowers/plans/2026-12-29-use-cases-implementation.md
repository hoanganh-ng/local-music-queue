# Use Cases and Ports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run an entire shared-speaker party through tested application actions with replaceable in-memory boundaries.

**Architecture:** `Room` and `Registry` stay the authorities. Every room event goes through one function that loads, applies, saves once and only then sends. Work that spans the Registry and a room is a sequence of separate saves, and whichever side would leak something if interrupted wakes itself to finish.

**Tech Stack:** Node.js 24, pnpm 11.4.0, strict TypeScript, Vitest, Biome, dependency-cruiser. No new dependency.

**Spec:** [Sprint specification](../specs/2026-12-29-use-cases-and-ports.md) and [approved room design](../specs/2026-12-28-shared-speaker-room-design.md). Read both, then [AGENTS.md](../../../AGENTS.md) and its reading list.

## Global Constraints

- Draft for [#45](https://github.com/hoanganh-ng/local-music-queue/issues/45). Begin only after the Product Owner approves the sprint with its four proposed defaults and this plan is on `dev`.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. One public action per file, named as a verb. Only functions listed under *Produces* are exported.
- Every exported use case takes `deps: Deps` first and checks its own permission. A step that skips a check is never exported.
- Nothing in core reads a clock, makes a random value or starts a timer. Tests never touch the network.
- Signatures, types and observable results here are fixed. Function bodies and private helpers are the Builder's.
- If a step contradicts the domain code, the design or a rule, stop that task and use section 5 of the specification.
- Before every commit run `pnpm fix`, then `pnpm check`. Expect every test green and no type, layer or style error. Commit only the task's own files.

## Review Focus

- A search finds nothing: the asker gets an empty result, not a timeout. (Task 9)
- A guest joins and closes the page before it connects: they are a member but not shown as here. (Task 8)
- Two people add the same song at the same moment: one waits, the other is told it is already waiting. (Task 10)
- The room ends while someone's search is running: the late answer changes nothing and brings nothing back. (Task 9)
- The speaker is offline when the owner changes volume: the new volume applies when it returns. (Task 12)

## Starting checkpoint

- [ ] Read `gh issue view 45 --comments` for the approval. Run `git fetch origin dev` and `git status --short`; keep unrelated work.
- [ ] Run `git switch -c feature/use-cases origin/dev`, `pnpm install --frozen-lockfile` and `pnpm check`. Expect 187 passing tests in 19 files. Record any difference before starting.

## Contracts

These types are used by many tasks. Create each file in the task named in the file map. Paths are under `packages/core/`.

```ts
// src/ports/room-store.ts
export type PersonLookup = {
  readonly kind: "person";
  readonly videoId: VideoId | null; // the one video a link asked for; null for a search
  readonly id: CommandId; // the command that asked for it
  readonly person: PersonId;
  readonly connection: ConnectionId;
  readonly order: number; // from lookupCount, because two requests can share a clock reading
  readonly due: EpochMs;
};
export type MixLookup = { readonly kind: "mix"; readonly id: EntryId; readonly due: EpochMs };
export type Lookup = PersonLookup | MixLookup;
export type ResultSet = {
  readonly person: PersonId;
  readonly lookup: CommandId;
  readonly order: number;
  readonly keptUntil: EpochMs;
  readonly videos: readonly FoundVideo[];
};
export type RoomRecord = {
  readonly room: RoomSnapshot;
  readonly pairing: PairingId; // fixed for the room's life: a changed pairing ends the room
  readonly player: ConnectionId | null; // null while the speaker is offline
  readonly hasHadPlayer: boolean;
  readonly commandNumber: number;
  readonly lookupCount: number;
  readonly positionReport: number; // newest accepted from the current player connection
  readonly logCount: number; // cursor of the newest log entry
  readonly lookups: readonly Lookup[];
  readonly results: readonly ResultSet[]; // at most one per person
  readonly askedAt: readonly (readonly [PersonId, readonly EpochMs[]])[];
  readonly commands: readonly CommandId[]; // newest COMMANDS_REMEMBERED accepted
  readonly isClosing: boolean;
};
export type LogEntry = { readonly cursor: number; readonly at: EpochMs; readonly event: RoomEvent };
export type RoomChange<R> = {
  readonly save: { readonly record: RoomRecord; readonly log: readonly LogEntry[] } | null;
  readonly wakeAt: EpochMs | null;
  readonly reply: R;
};
export type RoomStore = {
  change<R>(id: RoomId, apply: (record: RoomRecord | null) => RoomChange<R>): Promise<R>;
  remove(id: RoomId): Promise<void>; // record, log and wake-up; harmless if already gone
  readLog(id: RoomId, before: number | null, limit: number): Promise<readonly LogEntry[]>; // newest first
};

// src/ports/registry-store.ts
export type RegistryRecord = {
  readonly registry: RegistrySnapshot;
  readonly pairingIds: readonly (readonly [PersonId, PairingId])[];
  readonly starting: readonly (readonly [RoomId, EpochMs])[]; // reserved, not usable yet, and when to look again
};
export type RegistryChange<R> = {
  readonly save: RegistryRecord | null;
  readonly wakeAt: EpochMs | null;
  readonly reply: R;
};
export type RegistryStore = {
  change<R>(apply: (record: RegistryRecord) => RegistryChange<R>): Promise<R>;
};

// src/ports/connections.ts
export type Connection = { readonly id: ConnectionId; readonly person: PersonId | "screen" };
export type Connections = { inRoom(room: RoomId): readonly Connection[] }; // pages only, never the player
export type Delivery<Message> = { send(to: ConnectionId, message: Message): Promise<void> };

// src/ports/players.ts: players waiting at the Registry
export type PlayerNotice =
  | { readonly type: "go-to-room"; readonly room: RoomId }
  | { readonly type: "get-pairing-code" };
export type Players = {
  isOnline(player: PlayerId): boolean;
  send(player: PlayerId, notice: PlayerNotice): Promise<void>;
};
```

**What a store promises.** `change` runs one at a time per room, and one at a time for the Registry. `apply` is synchronous. The record, log entries and wake-up are stored together or not at all; on failure the promise rejects and nothing is stored. `wakeAt` replaces the scheduled wake-up even when `save` is null, so an alarm that finds nothing to do still leaves the next one set. The log keeps the newest `LOG_ENTRIES_KEPT`.

```ts
// src/usecases/messages.ts
export type WantedPlay = { readonly id: PlayId; readonly videoId: VideoId; readonly fromSeconds: number };
export type RoomMessage =
  | { readonly type: "room"; readonly view: RoomView }
  | { readonly type: "screen"; readonly view: ScreenView }
  | { readonly type: "log"; readonly lines: readonly LogLine[] }
  | { readonly type: "results"; readonly lookup: CommandId; readonly videos: readonly FoundVideo[] }
  | { readonly type: "lookup-failed"; readonly lookup: CommandId; readonly reason: "timed-out" | "player-failed" }
  | { readonly type: "room-ended" }
  // To the player. "playback" is the whole wanted state; the highest number wins.
  | { readonly type: "playback"; readonly number: number; readonly play: WantedPlay | null; readonly isPaused: boolean; readonly volume: number }
  | { readonly type: "search"; readonly lookup: CommandId; readonly text: string }
  | { readonly type: "resolve"; readonly lookup: CommandId; readonly videoId: VideoId }
  | { readonly type: "find-mix"; readonly lookup: EntryId; readonly seed: VideoId };
export type Deps = {
  readonly rooms: RoomStore;
  readonly registry: RegistryStore;
  readonly connections: Connections;
  readonly delivery: Delivery<RoomMessage>;
  readonly players: Players;
  readonly now: () => EpochMs;
  readonly newId: () => string;
  readonly randomBytes: () => Uint8Array;
};
export type MemberRequest = { readonly room: RoomId; readonly person: PersonId; readonly connection: ConnectionId; readonly command: CommandId };
export type PlayerSource = { readonly room: RoomId; readonly pairing: PairingId; readonly connection: ConnectionId };
```

`person`, `connection` and `pairing` come from the adapter's verified connection, never from message text. `command` comes from the page and is new for each deliberate action.

### One order for every room event

```ts
// src/usecases/run-room-event.ts
export function runRoomEvent<R extends string, V extends object>(
  deps: Deps, id: RoomId,
  act: (work: RoomWork) => Outcome<R>,
  respond?: (record: RoomRecord) => V, // built from the final record, after step 7
): Promise<Outcome<R | "room-ended", V>>;
export function runMemberAction<R extends string>(
  deps: Deps, from: MemberRequest, act: (work: RoomWork) => Outcome<R>,
): Promise<Outcome<R | "room-ended" | "not-a-member">>;
export function runPlayerReport(
  deps: Deps, from: PlayerSource, act: (work: RoomWork) => void,
): Promise<Outcome<"room-ended" | "not-the-player">>;

// src/usecases/room-work.ts: one event's working copy. Nothing leaves it before the save.
export class RoomWork {
  readonly room: Room;
  readonly draft: { -readonly [K in Exclude<keyof RoomRecord, "room">]: RoomRecord[K] };
  readonly now: EpochMs; // read once per event
  readonly newId: () => string;
  constructor(record: RoomRecord, now: EpochMs, newId: () => string);
  log(result: Events): void;
  tell(to: ConnectionId, message: RoomMessage): void;
  tellView(to: ConnectionId, person: PersonId): void; // the person's view of the final record
  tellPlayer(message: RoomMessage): void; // nothing if the speaker is offline
  commandPlayer(): void; // send the wanted state even if it did not change
}
```

Inside `rooms.change`:

1. No record: `room-ended`, `wakeAt` null. Closing record: `room-ended`, `wakeAt` now + `CLEANUP_RETRY_MS`, save nothing.
2. `Room.tick(now)`. If the room ended, set `isClosing` and skip to step 6.
3. Drop lookups with `due <= now`, telling each person's asking connection `timed-out`. Drop results with `keptUntil <= now`.
4. Run `act`. `runMemberAction` first refuses as `not-a-member` anyone who is not a member or whose `from.connection` is not an open page of that person in this room, so a big screen can never act; then answers a remembered command with `tellView` and `{ ok: true }`, changing nothing; then calls `noteActivity`; then acts; then remembers the command if it was accepted. `runPlayerReport` refuses any source whose pairing and connection are not both the record's.
5. Unless closing: `startNext`, then ask for a mix if `wantsAutoPick`. Drop a pending mix the room no longer waits for.
6. If the current play's ID, whether the room is paused, or the volume differs from the loaded record, or `commandPlayer` was called, and the speaker is online, add one `playback` command with the next number. Starting to sound and position reports are not differences.
7. Build views and the response from the final record. Save if the record differs from the loaded one. `wakeAt` is the earliest of `Room.nextWakeAt` and every lookup's `due`, or now + `CLEANUP_RETRY_MS` when closing.

After `change` resolves: send what was collected. For each open page, send its view if that page's view changed, and new log lines to members. A closing room instead sends `room-ended` to its pages and player, and nothing else. Send to everyone at once and catch each failure separately; a failed send never changes the result. Then, if closing, call `finishClosing` and ignore its failure, because the room's wake-up repeats it. If `change` rejects, let it reject and send nothing.

### Test world

`test/usecases/world.ts` holds every stand-in and is built up from Task 2. It has no rules of its own. `Deps` likewise gains each field, and each port file is created, in the task that first uses it.

```ts
export const owner, ann, ben: Profile;         // IDs "sub-owner", "sub-ann", "sub-ben"; names Olga, Ann, Ben
export const speaker: PlayerId;                // "speaker-1", online from the start
export const PLAYER: ConnectionId;             // the speaker's first room connection
export function video(name: string): FoundVideo;    // aSong(name), not live
export function typed(text: string): Code;
export class World {
  now: EpochMs; readonly deps: Deps;
  registry: RegistryRecord;
  readonly rooms: Map<RoomId, { record: RoomRecord; log: LogEntry[]; wakeAt: EpochMs | null }>;
  readonly open: (Connection & { room: RoomId })[];
  readonly dead: Set<ConnectionId>;            // sending to these rejects
  readonly sent: { to: ConnectionId; message: RoomMessage }[];
  readonly notices: { player: PlayerId; notice: PlayerNotice }[];
  readonly count: { roomReads: number; roomWrites: number; logReads: number; registryReads: number; registryWrites: number };
  failNext: "room.change" | "room.remove" | "registry.change" | null; // rejects once, before storing
  steps: number; stopAfter: number;            // port calls made (saves, sends, notices); every later one rejects, like a stopped process
  record(id: RoomId): RoomRecord;
  copy(): World;                               // the saved data, time and open pages only, for trying something without disturbing this one
  to(connection: ConnectionId): RoomMessage[];
  playback(connection: ConnectionId): Extract<RoomMessage, { type: "playback" }>[];
  advance(ms: number): Promise<void>;          // moves time, running wakeRoom and wakeRegistry at saved times, in order
}
export class Party {                           // drives one room through public use cases only
  readonly world: World; readonly room: RoomId;
  constructor(world: World, room: RoomId);
  from(person: PersonId, connection?: ConnectionId): MemberRequest; // new command each call; tab is `tab-<person>`
  player(connection?: ConnectionId): PlayerSource;
  connect(held?: HeldPlay | null, connection?: ConnectionId): ReturnType<typeof connectPlayer>;
  join(profile: Profile): Promise<void>;       // joinRoom, then openTab
  openTab(profile: Profile, connection?: ConnectionId): ReturnType<typeof connectMember>; // passive
  add(person: PersonId, name: string): ReturnType<typeof addSong>; // search, answer, add
  get current(): PlaySnapshot | null;
  get waiting(): string[];                     // titles
}
export function paired(world?: World): Promise<World>;  // speaker paired to owner
export function party(world?: World): Promise<Party>;   // started, owner's page open, speaker connected
/** A stand-in player keeping to the rules in the handoff list. Task 13. */
export function follow(commands: readonly Extract<RoomMessage, { type: "playback" }>[]): { started: PlayId[]; playing: PlayId | null; isPaused: boolean; volume: number };
/** Whether the room still accepts this player: an empty `runPlayerReport` on a copy. */
export function isAccepted(world: World, from: PlayerSource): Promise<boolean>;
/** Repeats setUp and act, stopping the process after 0, 1, 2... port calls until a run is not stopped. check starts with the process running again. */
export function atEveryStop<S extends { readonly world: World }>(
  setUp: () => Promise<S>, act: (state: S) => Promise<unknown>, check: (state: S) => Promise<void>,
): Promise<number>; // how many stops were tried
```

Stores pass every record through `roundTrip` both ways, so nothing survives except saved data: each event is already a reload. `cur(p)` in the tests below is `p.current?.id ?? playId("none")`. 

Until the real actions exist, the world sets up state itself, and each named task replaces that part: a paired owner (Task 3), a started room with its place in the Registry (Task 5), the connected speaker (Task 6), `join` and `openTab` (Task 8), `add` (Tasks 9 and 10; no earlier task uses it). Seeds are made with the domain classes, never by hand-written snapshots. Tests stay the same when a seed is replaced.

## File map

One row per task. Use case files are in `src/usecases/`, ports in `src/ports/`. Tests are `test/usecases/<first file name>.test.ts`.

|Task|IDs|Creates|Modifies|
|---|---|---|---|
|1|limits, terms|`src/domain/lookup-limit.ts`|design, `src/domain/ids.ts`, `src/domain/limits.ts`, `src/domain/registry.ts`, `src/domain/permissions.ts`|
|2|H1 H2 D9|`set-volume.ts`, `wake-room.ts`, `run-room-event.ts`, `room-work.ts`, `messages.ts`, `room-view.ts`, `log-line.ts`, ports `room-store.ts`, `connections.ts`, `test/usecases/world.ts`||
|3|A1 A2|`pair-player.ts`, `offer-pairing-code.ts`, `read-pairing.ts`, `change-registry.ts`, port `registry-store.ts`|`messages.ts`, `world.ts`|
|4|B6 H3|`end-room.ts`, `close-room.ts`, `finish-closing.ts`|`run-room-event.ts`|
|5|B1 H4|`start-room.ts`, `settle-start.ts`, `wake-registry.ts`, port `players.ts`|`messages.ts`, `world.ts`|
|6|A5, first connection|`connect-player.ts`, `disconnect-player.ts`, `route-player.ts`|`world.ts`|
|7|A3 A4|`replace-player.ts`, `unpair-player.ts`, `change-pairing.ts`||
|8|B2–B5 G1–G4|`join-room.ts`, `connect-member.ts`, `disconnect-member.ts`, `read-activity.ts`, `watch-room.ts`|`room-view.ts`, `log-line.ts`, `world.ts`|
|9|C1–C4|`search-songs.ts`, `resolve-link.ts`, `ask-player.ts`, `receive-lookup.ts`|`world.ts`|
|10|C5 D1|`add-song.ts`|`room-work.ts`, `world.ts`|
|11|C6 C7|`remove-song.ts`, `move-song.ts`||
|12|D2–D5 D10 D11|`report-started.ts`, `report-position.ts`, `report-ended.ts`, `report-failed.ts`|`connect-player.ts`, `disconnect-player.ts`|
|13|D6–D8|`skip-song.ts`, `pause-room.ts`, `resume-room.ts`|`world.ts`|
|14|E1–E3|`open-vote.ts`, `cast-vote.ts`||
|15|F1–F5|`switch-auto-queue.ts`|`receive-lookup.ts`, `room-work.ts`|
|16|whole party|`test/usecases/party.test.ts`||

Each task follows the same cycle: write its tests, run `pnpm test packages/core/test/usecases/<file>` and see them fail for the missing behaviour, implement, run again until green, then `pnpm fix && pnpm check` and commit with the message given. Test bodies omit imports.

---

### Task 1: Record the approved rules and shared names

**Interfaces — Produces**

- `ids.ts`: `ConnectionId`, `PairingId`, `CommandId` with `connectionId()`, `pairingId()`, `commandId()`, like the existing ones.
- `limits.ts`: `LOOKUPS_PER_WINDOW = 10`, `LOOKUP_WINDOW_MS = 60_000`, `LOOKUP_TIMEOUT_MS = 15_000`, `RESULTS_PER_LOOKUP = 10`, `RESULTS_KEPT_MS = 600_000`, `COMMANDS_REMEMBERED = 200`, `LOG_ENTRIES_KEPT = 500`, `LOG_PAGE_SIZE = 50`, `CLEANUP_RETRY_MS = 30_000`, `CODE_ATTEMPTS = 5`.
- `lookup-limit.ts`: `takeLookupSlot(asked: readonly EpochMs[], now: EpochMs): EpochMs[] | null` returns the times to keep including this one, or null when the limit is reached.
- `Registry.playerOf(owner: PersonId): PlayerId | null` and `Registry.roomOf(owner: PersonId): OpenRoom | null`, reading `Pairings.playerOf` and `OpenRooms.ofOwner`.
- `actionsOf(role: Role): readonly Action[]` in `permissions.ts`: every action `isAllowed` permits.

- [ ] In the design add these rules, only as the Product Owner approved them. To 7.5: "Each person, including the owner, can make at most 10 searches and link requests together in any 60 seconds in a room, however many pages they have open.", "A pasted link shows its song first; the person then adds it." and "A search shows at most 10 results. A person can add only from the newest search they made that was answered, for 10 minutes. An older search answered later is still shown but does not replace it." To 7.6: "A request for similar songs without an answer after 15 seconds counts as failed picking."
- [ ] Write `test/domain/lookup-limit.test.ts` and extend `registry.test.ts` with `playerOf` and `roomOf` before and after pairing, opening and closing, and `permissions.test.ts` with `actionsOf` for both roles.

```ts
test("allows ten lookups in a minute and frees a slot as each turns a minute old", () => {
  const ten = Array.from({ length: 10 }, () => T0);
  expect(takeLookupSlot(ten.slice(1), T0)).toHaveLength(10);
  expect(takeLookupSlot(ten, T0 + 59_999)).toBeNull();
  expect(takeLookupSlot(ten, T0 + 60_000)).toEqual([T0 + 60_000]);
});
```

- [ ] Implement, verify, commit `feat: record lookup rules and connection names`.

### Task 2: One path for every room event

**Interfaces — Produces**

- Everything under *Contracts* and *One order for every room event*. `finishClosing` arrives in Task 4; until then a closing room only saves and sends.
- `setVolume(deps: Deps, from: MemberRequest, percent: number): Promise<Outcome<"forbidden" | "out-of-range" | "room-ended" | "not-a-member">>`
- `wakeRoom(deps: Deps, id: RoomId): Promise<void>`
- `roomView(record: RoomRecord, person: PersonId, now: EpochMs): RoomView`, `screenView(record: RoomRecord): ScreenView`, `toLogLine(entry: LogEntry, members: MembersSnapshot): LogLine`. `now` is the event's time. Task 8 fixes their fields; here `roomView` needs only code, role, volume and `isSpeakerOnline`.

- [ ] Write the tests.

```ts
test("saves once, then tells everyone who can be reached", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  w.dead.add(connectionId("tab-sub-ann"));
  const { roomWrites, logReads } = w.count;
  expect(await setVolume(w.deps, p.from(owner.id), 40)).toEqual({ ok: true });
  expect(w.count).toMatchObject({ roomWrites: roomWrites + 1, logReads });
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: null, volume: 40 });
  expect(w.to(connectionId("tab-sub-owner")).at(-1)).toMatchObject({ type: "room", view: { volume: 40 } });
});
test("sends nothing when saving fails", async () => {
  const p = await party();
  const w = p.world;
  w.sent.length = 0;
  w.failNext = "room.change";
  await expect(setVolume(w.deps, p.from(owner.id), 10)).rejects.toThrow();
  expect(w.sent).toEqual([]);
  expect(w.record(p.room).room.volume).toBe(100);
});
test("a refused action is still activity, a repeated one is not", async () => {
  const p = await party();
  const w = p.world;
  const active = () => w.record(p.room).room.lastActivityAt;
  w.now += SECOND;
  expect(await setVolume(w.deps, p.from(owner.id), 101)).toEqual({ ok: false, reason: "out-of-range" });
  expect(active()).toBe(w.now);
  const change = p.from(owner.id);
  await setVolume(w.deps, change, 30);
  await setVolume(w.deps, p.from(owner.id), 50);
  const before = active();
  w.now += SECOND;
  expect(await setVolume(w.deps, change, 30)).toEqual({ ok: true });
  expect(w.record(p.room).room.volume).toBe(50);
  expect(active()).toBe(before);
});
test("an action at the twelfth idle hour finds the room ended", async () => {
  const p = await party();
  p.world.now = p.world.record(p.room).room.lastActivityAt + 12 * HOUR;
  expect(await setVolume(p.world.deps, p.from(owner.id), 10)).toEqual({ ok: false, reason: "room-ended" });
});
test("an extra wake-up saves nothing and leaves the next one set", async () => {
  const p = await party();
  const w = p.world;
  const { roomWrites } = w.count;
  const wakeAt = w.rooms.get(p.room)?.wakeAt;
  await wakeRoom(w.deps, p.room);
  expect(w.count.roomWrites).toBe(roomWrites);
  expect(w.rooms.get(p.room)?.wakeAt).toBe(wakeAt);
});
```

- [ ] Also prove: a stranger's action, and one sent from a big screen's connection in the owner's name, are refused as `not-a-member` and leave `lastActivityAt` alone; at 3 idle hours the auto queue rests before the action wakes it, in that log order; the 201st accepted command forgets the first.
- [ ] Implement, verify, commit `feat: run every room event through one path`.

### Task 3: Pair a player

**Interfaces — Produces**

- `changeRegistry<R>(deps: Deps, act: (work: RegistryWork) => R): Promise<R>` with `RegistryWork = { registry: Registry; pairingIds: Map<PersonId, PairingId>; starting: Map<RoomId, EpochMs>; now: EpochMs }`. Saves only a changed record. `wakeAt` is the earliest `starting` time, or null.
- `offerPairingCode(deps: Deps, player: PlayerId): Promise<Outcome<"already-paired" | "unavailable", { readonly code: Code; readonly expiresAt: EpochMs }>>`, at most `CODE_ATTEMPTS` codes.
- `type Claim = { readonly by: PersonId; readonly code: Code; readonly attemptKey: AttemptKey }`
- `pairPlayer(deps: Deps, claim: Claim): Promise<Outcome<"too-many-attempts" | "wrong-code" | "has-player">>`. Success stores a new pairing ID. `wrong-code` is recorded in the same save.
- `type Confirmed = { readonly pairing: PairingId; readonly room: RoomId | null }`, `readPairing(deps: Deps, by: PersonId): Promise<Confirmed | null>`: what a confirmation page shows and sends back.

- [ ] Write the tests.

```ts
test("blocks a person after five wrong codes, without storing who they are", async () => {
  const w = new World();
  const claim = { by: owner.id, code: typed("ABCDEFGH"), attemptKey: attemptKey("opaque") };
  for (let i = 0; i < 5; i++)
    expect(await pairPlayer(w.deps, claim)).toEqual({ ok: false, reason: "wrong-code" });
  const { registryWrites } = w.count;
  expect(await pairPlayer(w.deps, claim)).toEqual({ ok: false, reason: "too-many-attempts" });
  expect(w.count.registryWrites).toBe(registryWrites);
  expect(JSON.stringify(w.registry)).not.toContain(owner.id);
});
test("a code works once and a renewed one replaces it", async () => {
  const w = new World();
  const old = await offerPairingCode(w.deps, speaker);
  const offer = await offerPairingCode(w.deps, speaker);
  if (!old.ok || !offer.ok) throw new Error("no code");
  const claim = (by: PersonId, code: Code) => pairPlayer(w.deps, { by, code, attemptKey: attemptKey(by) });
  expect(await claim(owner.id, old.code)).toEqual({ ok: false, reason: "wrong-code" });
  expect(await claim(owner.id, offer.code)).toEqual({ ok: true });
  expect(await claim(ann.id, offer.code)).toEqual({ ok: false, reason: "wrong-code" });
  expect(await offerPairingCode(w.deps, speaker)).toEqual({ ok: false, reason: "already-paired" });
});
```

- [ ] Also prove: a code taken by another waiting player is retried with new bytes; bytes that never make a code give `unavailable` and no write; a code is refused exactly 10 minutes after the offer; a failed save rejects and leaves nobody paired; an owner with a player gets `has-player` and the offered code stays usable.
- [ ] Implement, verify, commit `feat: pair a player with a one-time code`.

### Task 4: End a room without leaking its place

**Interfaces — Produces**

- `endRoom(deps: Deps, from: MemberRequest): Promise<Outcome<"forbidden" | "room-ended" | "not-a-member">>` sets `draft.isClosing`; the shared path does the rest.
- `finishClosing(deps: Deps, id: RoomId): Promise<void>`: `Registry.closeRoom(id)` and forget it in `starting`, then `rooms.remove(id)`. In that order, so the record and its wake-up outlive the place.
- `closeRoom(deps: Deps, id: RoomId): Promise<void>`: ends a room for the service itself (Tasks 5 and 7). Rejects if any step failed. Not for adapters.

- [ ] Write the tests.

```ts
test("an ending stopped anywhere is finished by saved wake-ups alone", async () => {
  const setUp = async () => {
    const p = await party();
    return { world: p.world, p, former: p.player() };
  };
  const end = ({ world, p }: Awaited<ReturnType<typeof setUp>>) => endRoom(world.deps, p.from(owner.id));
  const stops = await atEveryStop(setUp, end, async ({ world: w, p, former }) => {
    const hasBegun = w.rooms.get(p.room)?.record.isClosing !== false;
    expect(await isAccepted(w, former)).toBe(!hasBegun);
    await w.advance(CLEANUP_RETRY_MS);
    expect(w.rooms.has(p.room)).toBe(!hasBegun);
    expect(w.registry.registry.openRooms.rooms).toHaveLength(hasBegun ? 0 : 1);
  });
  expect(stops).toBeGreaterThanOrEqual(3);
});
test("refuses everything while closing and tells the speaker to stop", async () => {
  const p = await party();
  const w = p.world;
  w.failNext = "registry.change";
  expect(await endRoom(w.deps, p.from(owner.id))).toEqual({ ok: true });
  expect(w.record(p.room).isClosing).toBe(true);
  expect(w.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
  expect(await setVolume(w.deps, p.from(owner.id), 10)).toEqual({ ok: false, reason: "room-ended" });
});
test("an expired room frees its place", async () => {
  const p = await party();
  await p.world.advance(12 * HOUR);
  expect(p.world.rooms.size).toBe(0);
  expect(p.world.registry.registry.openRooms.rooms).toEqual([]);
  expect(p.world.to(PLAYER).at(-1)).toEqual({ type: "room-ended" });
});
```

- [ ] Also prove: a guest cannot end the room; the pairing survives; `advance` through several failed retries still finishes.
- [ ] Implement, verify, commit `feat: end a room without leaking its place`.

### Task 5: Start a room once

**Interfaces — Produces**

- `startRoom(deps: Deps, owner: Profile): Promise<Outcome<"no-player" | "player-offline" | "service-full" | "start-failed", { readonly room: RoomId }>>`
- `settleStart(deps: Deps, id: RoomId): Promise<boolean>`: whether the room is now usable.
- `wakeRegistry(deps: Deps): Promise<void>`: moves each due `starting` time on by `CLEANUP_RETRY_MS`, then settles those rooms.

Sequence. Each line is one save.

1. Registry: `startRoom` with a new ID and code. If new, `starting.set(id, now + CLEANUP_RETRY_MS)`. `code-taken` tries another code, at most `CODE_ATTEMPTS`. An existing `starting` room continues below. An existing usable one is returned only after an empty `runRoomEvent` shows it is live; if that says `room-ended`, `closeRoom` it and begin again, within the same `CODE_ATTEMPTS`.
2. Room, only if it has no record: `Room.open`, `arrive(owner)`, `leave(owner)`, `playerLost(now)`. Save the `joined` entry; do not log the loss. `player: null`, `hasHadPlayer: false`. The owner counts as here once a page connects, and nothing plays until the speaker connects.
3. `settleStart`: read whether the room exists and is not closing. Then, in one Registry save, forget it in `starting`; if it did not exist and was still in `starting`, also close it. A room no longer in `starting` was published by another attempt and keeps its place. If it exists but its place is gone, `closeRoom`. If usable, send the owner's player `go-to-room`; a failed send changes nothing, because the player learns its room from `routePlayer`.

If step 2 fails, still run step 3. If a store call in step 3 or while closing the old room fails, return `start-failed`; saved wake-ups finish the work.

- [ ] Write the tests.

```ts
test("starts one room, sends the waiting speaker there and plays nothing before it arrives", async () => {
  const w = await paired();
  const first = await startRoom(w.deps, owner);
  if (!first.ok) throw new Error(first.reason);
  expect(await startRoom(w.deps, owner)).toEqual(first);
  expect(w.notices).toEqual([{ player: speaker, notice: { type: "go-to-room", room: first.room } }]);
  expect(w.record(first.room)).toMatchObject({ player: null, room: { playerLostAt: w.now } });
  expect(w.rooms.get(first.room)?.log.map((entry) => entry.event.type)).toEqual(["joined"]);
  await w.advance(4 * HOUR);
  expect(w.rooms.size).toBe(0);
});
test("a start stopped anywhere ends usable or gone, never half way", async () => {
  const setUp = async () => ({ world: await paired() });
  await atEveryStop(setUp, ({ world }) => startRoom(world.deps, owner), async ({ world: w }) => {
    await w.advance(CLEANUP_RETRY_MS);
    expect(w.registry.starting).toEqual([]);
    expect([...w.rooms.keys()]).toEqual(w.registry.registry.openRooms.rooms.map((room) => room.id));
    expect(await startRoom(w.deps, owner)).toMatchObject({ ok: true });
    expect(w.rooms.size).toBe(1);
  });
});
test("starting again never leads back to a room that has ended", async () => {
  const ending = await party();
  ending.world.failNext = "registry.change";
  await endRoom(ending.world.deps, ending.from(owner.id));
  const expired = await party();
  expired.world.now += 12 * HOUR;
  for (const p of [ending, expired]) {
    const again = await startRoom(p.world.deps, owner);
    if (!again.ok) throw new Error(again.reason);
    expect(again.room).not.toBe(p.room);
    await p.world.advance(CLEANUP_RETRY_MS);
    expect([...p.world.rooms.keys()]).toEqual([again.room]);
  }
});
test("a busy Registry cannot postpone finishing a start", async () => {
  const w = await paired();
  w.steps = 0;
  w.stopAfter = 1;
  await startRoom(w.deps, owner).catch(() => undefined);
  w.stopAfter = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 4; i++) {
    await w.advance(10 * SECOND);
    await readPairing(w.deps, owner.id);
  }
  expect(w.registry.registry.openRooms.rooms).toEqual([]);
});
```

- [ ] Also prove: two owners asking together for the last of 20 places get one room and one `service-full`; a place freed by an ended room can be taken; no player and an offline player are refused without a write; a taken code is retried; a place released while the room was being created ends that room; a `settleStart` that read "no room" just before another attempt created and published it leaves that room its place; a failed `go-to-room` still returns the room, and `finishClosing` for the old room, run again, leaves the new one alone.
- [ ] Replace the seeded room in `party()` with `startRoom`. Implement, verify, commit `feat: start a room once and settle failed starts`.

### Task 6: Bring the speaker into its room

**Interfaces — Produces**

- `routePlayer(deps: Deps, player: PlayerId): Promise<"unpaired" | "wait" | { readonly room: RoomId; readonly pairing: PairingId }>`. A `starting` room is `wait`. A player whose room answers `room-ended` asks again; that answer has already repeated the cleanup.
- `type HeldPlay = { readonly play: PlayId } & ({ readonly state: "loading" } | { readonly state: "sounding" | "paused"; readonly atSeconds: number } | { readonly state: "ended" } | { readonly state: "failed"; readonly hadStarted: boolean; readonly why: string })`
- `connectPlayer(deps: Deps, from: PlayerSource, held: HeldPlay | null): Promise<Outcome<"room-ended" | "not-the-player">>` checks the pairing only, makes `from.connection` the current one, resets `positionReport` to 0, calls `playerReturned`, logs it only if `hasHadPlayer`, and calls `commandPlayer`. Task 12 adds `held`.
- `disconnectPlayer(deps: Deps, from: PlayerSource): Promise<Outcome<"room-ended" | "not-the-player">>` sets `player: null` and calls `playerLost`.

- [ ] Write the tests.

```ts
test("the first arrival is not a return, and gets the wanted state", async () => {
  const p = await party();
  expect(p.world.rooms.get(p.room)?.log.map((entry) => entry.event.type)).toEqual(["joined"]);
  expect(p.world.playback(PLAYER)).toEqual([{ type: "playback", number: 1, play: null, isPaused: false, volume: 100 }]);
});
test("a late disconnect from an old connection changes nothing", async () => {
  const p = await party();
  const w = p.world;
  await p.connect(null, connectionId("player-2"));
  expect(await disconnectPlayer(w.deps, p.player())).toEqual({ ok: false, reason: "not-the-player" });
  expect(w.record(p.room).player).toBe("player-2");
});
```

- [ ] Also prove: routing is `unpaired`, `wait`, the room, then `wait` again after it ends; another pairing ID is refused; loss and return are each logged once; room events make no Registry reads; a player that missed `go-to-room` finds its room through `routePlayer`.
- [ ] Replace the seeded connection in `party()`. Implement, verify, commit `feat: bring the speaker into its room`.

### Task 7: Replace or unpair a player

**Interfaces — Produces**

- `replacePlayer(deps: Deps, claim: Claim, seen: Confirmed): Promise<Outcome<"too-many-attempts" | "wrong-code" | "has-player" | "stale-confirmation">>`
- `unpairPlayer(deps: Deps, by: PersonId, seen: Confirmed): Promise<Outcome<"stale-confirmation">>`

Both: (1) in the Registry check that `seen.pairing` is the owner's pairing and the open room is `seen.room` or none, and for a replacement that the code would be accepted, trying it on a restored copy and recording a wrong one; (2) `closeRoom` if a room is open; (3) in one Registry save check again, now requiring no open room, then change the pairing and its ID; (4) send the former player `get-pairing-code`. A rejection in step 2 is a rejection of the whole action: the owner asks again with the same confirmation.

- [ ] Write the tests.

```ts
const second = playerId("speaker-2");
async function confirmed() {
  const p = await party();
  const seen = await readPairing(p.world.deps, owner.id);
  const offer = await offerPairingCode(p.world.deps, second);
  if (seen === null || !offer.ok) throw new Error("not ready");
  const claim = { by: owner.id, code: offer.code, attemptKey: attemptKey("k") };
  return { world: p.world, p, former: p.player(), seen, claim };
}
type Ready = Awaited<ReturnType<typeof confirmed>>;
const changes = [
  { name: "replacing", run: (s: Ready) => replacePlayer(s.world.deps, s.claim, s.seen) },
  { name: "unpairing", run: (s: Ready) => unpairPlayer(s.world.deps, owner.id, s.seen) },
];
test.each(changes)("$name, stopped anywhere, never leaves a former speaker with a room", async ({ run }) => {
  await atEveryStop(confirmed, run, async (s) => {
    const { world: w, p, former } = s;
    const isFormer = async () => (await routePlayer(w.deps, speaker)) === "unpaired";
    const wasLive = w.rooms.get(p.room)?.record.isClosing === false;
    expect(await isAccepted(w, former)).toBe(wasLive);
    if (await isFormer()) expect(wasLive).toBe(false);
    await w.advance(CLEANUP_RETRY_MS);
    expect(w.rooms.has(p.room)).toBe(wasLive);
    expect(w.registry.registry.openRooms.rooms).toHaveLength(wasLive ? 1 : 0);
    if (!(await isFormer())) expect(await run(s)).toEqual({ ok: true });
    expect(await isFormer()).toBe(true);
    expect(await isAccepted(w, former)).toBe(false);
    expect(await unpairPlayer(w.deps, owner.id, s.seen)).toEqual({ ok: false, reason: "stale-confirmation" });
  });
});
```

- [ ] Also prove: a wrong code counts and leaves the room playing; a confirmation given before a room opened is stale; unpairing without a room; a room the owner starts between steps 2 and 3 makes the action `stale-confirmation` and keeps playing; after replacing, the owner starts a new room with the new player and the former player's late reports, the old confirmation and the old room's wake-up leave it alone; the same machine paired again gets a new pairing ID, so an old confirmation is stale.
- [ ] Implement, verify, commit `feat: replace or unpair a player`.

### Task 8: Join, come back and see the room

**Interfaces — Produces**

- `joinRoom(deps: Deps, request: { readonly code: Code; readonly attemptKey: AttemptKey; readonly profile: Profile }): Promise<Outcome<"too-many-attempts" | "no-such-room", { readonly room: RoomId; readonly view: RoomView }>>`. A wrong, `starting` or just-expired code is `no-such-room` and counts once. Calls `noteActivity` and `arrive`, then `leave` if the person has no open page yet.
- `connectMember(deps: Deps, request: { readonly room: RoomId; readonly profile: Profile; readonly isDeliberate: boolean }): Promise<Outcome<"room-ended" | "not-a-member", { readonly view: RoomView; readonly results: Pick<ResultSet, "lookup" | "videos"> | null }>>`. Always calls `arrive`; calls `noteActivity` only if deliberate. `results` are the person's own kept results, or null, so an answer whose page had closed is not lost; nothing else ever shows them.
- `disconnectMember(deps: Deps, request: { readonly room: RoomId; readonly person: PersonId; readonly connection: ConnectionId }): Promise<void>` calls `leave` when no other connection of that person is open.
- `watchRoom(deps: Deps, room: RoomId): Promise<Outcome<"room-ended", { readonly view: ScreenView }>>` for the big screen.
- `readActivity(deps: Deps, request: { readonly room: RoomId; readonly person: PersonId; readonly before: number | null }): Promise<Outcome<"room-ended" | "not-a-member", { readonly lines: readonly LogLine[] }>>`, `LOG_PAGE_SIZE` at a time.

```ts
type SongView = { readonly entry: EntryId; readonly song: Song; readonly addedBy: string | null; readonly isMine: boolean; readonly canRemove: boolean }; // addedBy null: chosen by the app; canRemove from mayRemove for waiting songs, false for the current one and on the screen
type PlayView = SongView & { readonly play: PlayId; readonly isStarting: boolean; readonly positionSeconds: number; readonly measuredAt: EpochMs };
type VoteView = { readonly closesAt: EpochMs; readonly totals: VoteTotals };
type RoomView = {
  readonly code: Code; readonly role: Role; readonly actions: readonly Action[]; // actionsOf(role); pages hold no rules
  readonly voteBlocked: "too-few-guests" | "already-kept" | null; // see below
  readonly current: PlayView | null; readonly waiting: readonly SongView[];
  readonly vote: (VoteView & { readonly mine: Choice | null }) | null;
  readonly pausedBecause: PauseReason | null; readonly volume: number;
  readonly isAutoQueueOn: boolean; readonly isSpeakerOnline: boolean;
};
type ScreenView = { readonly code: Code; readonly current: PlayView | null; readonly next: readonly SongView[]; readonly vote: VoteView | null }; // next 3
// LogLine: cursor, at, and the RoomEvent with every person as a display name and every entry as { title }.
```

`voteBlocked` lets a guest's page show "ask the owner" instead of the button. It is what `Room.openVote` answers for this guest and the current play at `now` on a restored copy, when that is one of these two; otherwise null, and always null for the owner or with nothing playing. The five-minute wait is not included, because it would pass without an event to update the page; the refusal says so. `too-few-guests` can likewise appear late, when a guest who left passes the hour with nothing else happening; the room still refuses correctly, so no wake-up is added for it.

- [ ] Write the tests.

```ts
test("a person is here while any of their pages is open, also after an automatic reconnect", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.openTab(ann, connectionId("ann-2"));
  const drop = async (id: string) => {
    w.open.splice(w.open.findIndex((open) => open.id === id), 1);
    await disconnectMember(w.deps, { room: p.room, person: ann.id, connection: connectionId(id) });
  };
  const isHere = () => w.record(p.room).room.members.members.find((m) => m.id === ann.id)?.isHere;
  await drop("ann-2");
  expect(isHere()).toBe(true);
  await drop("tab-sub-ann");
  expect(isHere()).toBe(false);
  const { lastActivityAt } = w.record(p.room).room;
  w.now += MINUTE;
  await p.openTab(ann);
  expect(isHere()).toBe(true);
  expect(w.record(p.room).room.lastActivityAt).toBe(lastActivityAt);
  expect(w.rooms.get(p.room)?.log.filter((entry) => entry.event.type === "joined")).toHaveLength(2);
});
test("no account ID reaches a page", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  w.open.push({ id: connectionId("tv"), person: "screen", room: p.room });
  await p.join(ben);
  const page = await readActivity(w.deps, { room: p.room, person: ann.id, before: null });
  expect(page).toMatchObject({ ok: true, lines: [{ event: { type: "joined", person: "Ben" } }, {}, {}] });
  expect(JSON.stringify([w.sent.map((sent) => sent.message), page, await watchRoom(w.deps, p.room)])).not.toContain("sub-");
});
```

- [ ] Also prove: joining without opening a page leaves `isHere` false; wrong, `starting` and expired codes read the same and the eleventh try is `too-many-attempts`; a storage failure counts no attempt; a stranger cannot connect or read the log; a passive reconnect cannot revive an expired room; of 501 entries, 2 to 501 are kept, and pages 501–452 then 451–402 stay right when one is added between them; another room's pages are sent nothing; a guest's `actions` lack the owner's.
- [ ] Implement, verify, commit `feat: join a room and see it safely`.

### Task 9: Find songs through the speaker

**Interfaces — Produces**

- `searchSongs(deps: Deps, from: MemberRequest, text: string)` and `resolveLink(deps: Deps, from: MemberRequest, videoId: VideoId)`, both `Promise<Outcome<"forbidden" | "player-offline" | "too-many-lookups" | "room-ended" | "not-a-member">>`. The lookup's ID is `from.command`. A refusal uses no slot.
- `askPlayer(deps, from, videoId: VideoId | null, message)`: what both share; its message goes to the player only after the lookup is saved.
- `receiveLookup(deps: Deps, from: PlayerSource, answer: { readonly lookup: CommandId | EntryId; readonly videos: readonly FoundVideo[] | null }): Promise<Outcome<"room-ended" | "not-the-player">>`. Null means it failed. Unknown lookups change nothing. For a link keep only the video that was asked for. Keep `RESULTS_PER_LOOKUP` for `RESULTS_KEPT_MS`, replacing the person's set only if this lookup's `order` is higher. Tell only the asking connection.

Turning a link into a video ID belongs to the page's adapter. Record as its obligation: accept `www.youtube.com/watch?v=dQw4w9WgXcQ`, `youtu.be/dQw4w9WgXcQ` and `music.youtube.com/watch?v=dQw4w9WgXcQ&list=x` as that one video; refuse a playlist alone and look-alike hosts.

- [ ] Write the tests.

```ts
test("answers only the asker, and the search asked last stays selectable, even in the same millisecond", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const [older, newer] = [p.from(ann.id), p.from(ann.id)];
  await searchSongs(w.deps, older, "a");
  await searchSongs(w.deps, newer, "b");
  await receiveLookup(w.deps, p.player(), { lookup: newer.command, videos: [video("b")] });
  await receiveLookup(w.deps, p.player(), { lookup: older.command, videos: [video("a")] });
  const seen = (tab: string) => w.to(connectionId(tab)).filter((message) => message.type === "results");
  expect(seen("tab-sub-ann")).toHaveLength(2);
  expect(seen("tab-sub-owner")).toEqual([]);
  expect(w.record(p.room).results).toMatchObject([{ lookup: newer.command }]);
  expect(await p.openTab(ann)).toMatchObject({ results: { lookup: newer.command, videos: [video("b")] } });
  expect(await p.openTab(owner)).toMatchObject({ results: null });
});
test("a link brings only the video it names", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await resolveLink(w.deps, ask, video("a").videoId);
  await receiveLookup(w.deps, p.player(), { lookup: ask.command, videos: [video("b"), video("a"), video("a")] });
  expect(w.record(p.room).results).toMatchObject([{ videos: [video("a")] }]);
});
test("an answer at fifteen seconds is too late", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  w.now += 15 * SECOND;
  await receiveLookup(w.deps, p.player(), { lookup: ask.command, videos: [video("a")] });
  const told = w.to(ask.connection).filter((message) => message.type === "results" || message.type === "lookup-failed");
  expect(told).toEqual([{ type: "lookup-failed", lookup: ask.command, reason: "timed-out" }]);
});
test("the eleventh lookup in a minute is refused, across tabs and kinds", async () => {
  const p = await party();
  const w = p.world;
  await p.openTab(owner, connectionId("tab-2"));
  for (let i = 0; i < 5; i++) {
    await searchSongs(w.deps, p.from(owner.id), "a");
    await resolveLink(w.deps, p.from(owner.id, connectionId("tab-2")), video("a").videoId);
  }
  w.sent.length = 0;
  expect(await searchSongs(w.deps, p.from(owner.id), "a")).toEqual({ ok: false, reason: "too-many-lookups" });
  expect(w.to(PLAYER)).toEqual([]);
});
```

- [ ] Also prove: before the speaker first connects a search is `player-offline`, and afterwards it is sent; the two searches answered in the order asked also leave the newer; a link answered only with other videos gives empty `results`; an empty answer gives empty `results`; twelve videos are cut to ten; a failed answer gives `player-failed`; an answer after the speaker reconnects counts; the timeout also fires from `advance` alone; an offline speaker is refused and uses no slot; an answer after the room ended creates nothing; an answer whose page has closed, or whose delivery fails, is in `results` when that person returns and in nobody else's; results are gone after 10 minutes; lookups add no log entry.
- [ ] Implement, verify, commit `feat: find songs through the speaker`.

### Task 10: Add a song and start it once

**Interfaces — Produces**

- `addSong(deps: Deps, from: MemberRequest, pick: { readonly lookup: CommandId; readonly videoId: VideoId }): Promise<Outcome<"forbidden" | "search-again" | "live-stream" | "limit-reached" | "already-waiting" | "room-ended" | "not-a-member">>`. The song comes from the person's saved results, never from the request. `search-again` covers any lookup or video not in them.
- Step 5 of the event order: `startNext` with a new play ID.

- [ ] Write the tests.

```ts
test("a repeated add neither queues nor plays again", async () => {
  const p = await party();
  const w = p.world;
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await receiveLookup(w.deps, p.player(), { lookup: ask.command, videos: [video("a")] });
  const add = p.from(owner.id);
  const pick = { lookup: ask.command, videoId: video("a").videoId };
  expect(await addSong(w.deps, add, pick)).toEqual({ ok: true });
  const commands = w.playback(PLAYER);
  expect(commands.at(-1)).toMatchObject({ play: { videoId: video("a").videoId, fromSeconds: 0 } });
  expect(await addSong(w.deps, add, pick)).toEqual({ ok: true });
  expect(p.waiting).toEqual([]);
  expect(w.playback(PLAYER)).toEqual(commands);
  expect(await addSong(w.deps, p.from(owner.id), pick)).toEqual({ ok: true });
  expect(p.waiting).toEqual(["a"]);
});
test("adds only what the speaker found for this person", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  const ask = p.from(owner.id);
  await searchSongs(w.deps, ask, "a");
  await receiveLookup(w.deps, p.player(), { lookup: ask.command, videos: [video("a"), { ...video("live"), isLive: true }] });
  const add = (person: PersonId, name: string) =>
    addSong(w.deps, p.from(person), { lookup: ask.command, videoId: video(name).videoId });
  expect(await add(ann.id, "a")).toEqual({ ok: false, reason: "search-again" });
  expect(await add(owner.id, "forged")).toEqual({ ok: false, reason: "search-again" });
  expect(await add(owner.id, "live")).toEqual({ ok: false, reason: "live-stream" });
  expect(await add(personId("stranger"), "a")).toEqual({ ok: false, reason: "not-a-member" });
});
```

- [ ] Also prove: with one song playing, five wait and the sixth is `limit-reached`; two people adding the same song together leave one waiting; an older result set is `search-again`; from `startRoom` on, a first search and add play a song.
- [ ] Implement, verify, commit `feat: add a found song and start it once`.

### Task 11: Remove and reorder waiting songs

**Interfaces — Produces**

- `removeSong(deps: Deps, from: MemberRequest, id: EntryId): Promise<Outcome<"not-waiting" | "forbidden" | "room-ended" | "not-a-member">>` using `mayRemove`.
- `moveSong(deps: Deps, from: MemberRequest, id: EntryId, toIndex: number): Promise<Outcome<"not-waiting" | "auto-pick" | "forbidden" | "room-ended" | "not-a-member">>`. A move that leaves the order as it was succeeds without a log entry.

- [ ] Write the test.

```ts
test("guests remove only their own waiting songs", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.add(owner.id, "playing");
  await p.add(owner.id, "olga's");
  await p.add(ann.id, "ann's");
  const id = (at: number) => w.record(p.room).room.playback.queue.entries[at]?.id ?? entryId("none");
  const started = p.current?.entry.id ?? entryId("none");
  expect(await removeSong(w.deps, p.from(ann.id), id(0))).toEqual({ ok: false, reason: "forbidden" });
  expect(await removeSong(w.deps, p.from(ann.id), id(1))).toEqual({ ok: true });
  expect(await removeSong(w.deps, p.from(owner.id), started)).toEqual({ ok: false, reason: "not-waiting" });
  expect(p.waiting).toEqual(["olga's"]);
});
```

- [ ] Also prove: the owner removes anyone's song; the owner's new order is what plays; `canRemove` in a guest's view is true for their own waiting song only, and false once it plays; a guest cannot move; an unchanged move logs nothing.
- [ ] Implement, verify, commit `feat: remove and reorder waiting songs`.

### Task 12: Follow the speaker through loss and return

**Interfaces — Produces**

- `reportStarted(deps, from: PlayerSource, id: PlayId)`, `reportPosition(deps, from, at: { readonly play: PlayId; readonly seconds: number; readonly number: number })`, `reportEnded(deps, from, id)`, `reportFailed(deps, from, id, why: string)`, each `Promise<Outcome<"room-ended" | "not-the-player">>`. A position's `number` rises within one player connection; one not above `positionReport` changes nothing. `why` is shown to everyone; the player's adapter supplies a safe text.
- `connectPlayer` handles `held` in this order: `reportStarted` if sounding, paused, ended, or failed after starting; `reportEnded` or `reportFailed`; `playerReturned(held.play)`, or `playerReturned(null)` when it holds nothing or is still loading, which gives the play 60 new seconds even if it had started before; `Room.reportPosition` if sounding or paused.

- [ ] Write the tests.

```ts
const cur = (p: Party) => p.current?.id ?? playId("none");
const startedCount = (p: Party) => p.world.rooms.get(p.room)?.log.filter((entry) => entry.event.type === "song-started").length;

test("a song that started while the speaker was away plays on past the old deadline", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await disconnectPlayer(w.deps, p.player());
  w.now += 30 * SECOND;
  await p.connect({ play: id, state: "sounding", atSeconds: 29 }, connectionId("player-2"));
  await w.advance(2 * MINUTE);
  expect(cur(p)).toBe(id);
  expect(startedCount(p)).toBe(1);
});
test("what the owner changed meanwhile reaches the returning speaker", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await reportStarted(w.deps, p.player(), id);
  await disconnectPlayer(w.deps, p.player());
  await setVolume(w.deps, p.from(owner.id), 20);
  const back = connectionId("player-2");
  await p.connect({ play: id, state: "paused", atSeconds: 50 }, back);
  expect(w.playback(back)).toMatchObject([{ play: { id, fromSeconds: 50 }, isPaused: false, volume: 20 }]);
});
test("a speaker that restarted gets the same song from where it was", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await reportStarted(w.deps, p.player(), id);
  w.now += 20 * SECOND;
  await disconnectPlayer(w.deps, p.player());
  w.now += MINUTE;
  await p.connect(null, connectionId("player-2"));
  expect(w.playback(connectionId("player-2"))).toMatchObject([{ play: { id, fromSeconds: 20 } }]);
  await reportStarted(w.deps, p.player(connectionId("player-2")), id);
  expect(startedCount(p)).toBe(1);
});
test("a song loading again on return fails if it never sounds", async () => {
  for (const hadStarted of [false, true]) {
    const p = await party();
    const w = p.world;
    await p.add(owner.id, "one");
    const id = cur(p);
    if (hadStarted) await reportStarted(w.deps, p.player(), id);
    await disconnectPlayer(w.deps, p.player());
    await p.connect({ play: id, state: "loading" }, connectionId("player-2"));
    await w.advance(MINUTE - 1);
    expect(cur(p)).toBe(id);
    await w.advance(1);
    expect(p.current).toBeNull();
  }
});
test("a repeated or older position report does not turn the song back", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  const id = cur(p);
  await reportStarted(w.deps, p.player(), id);
  const commands = w.playback(PLAYER);
  await reportPosition(w.deps, p.player(), { play: id, seconds: 10, number: 2 });
  const { measuredAt } = p.current ?? {};
  w.now += 10 * SECOND;
  await reportPosition(w.deps, p.player(), { play: id, seconds: 10, number: 2 });
  await reportPosition(w.deps, p.player(), { play: id, seconds: 5, number: 1 });
  expect(p.current).toMatchObject({ positionSeconds: 10, measuredAt });
  expect(w.playback(PLAYER)).toEqual(commands);
});
test("a song that ended while away is not played again", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await p.add(owner.id, "two");
  const id = cur(p);
  await disconnectPlayer(w.deps, p.player());
  await p.connect({ play: id, state: "ended" }, connectionId("player-2"));
  expect(p.current?.entry.song.title).toBe("two");
  expect(startedCount(p)).toBe(1);
});
```

- [ ] Also prove: reports for an earlier play or from an old connection change nothing; no answer for 60 seconds fails the play and, with nothing waiting, commands `play: null`; a failure while away is logged once; three failures pause the room with songs still waiting; a position report saves without a log entry; a restarted speaker that never confirms fails the play 60 seconds after its return; return one millisecond before 4 hours works, at 4 hours the room has ended.
- [ ] Implement, verify, commit `feat: follow the speaker through loss and return`.

### Task 13: Owner playback controls

**Interfaces — Produces**

- `skipSong(deps: Deps, from: MemberRequest, seen: PlayId)`, refusing `"nothing-playing" | "stale-play"`.
- `pauseRoom(deps: Deps, from: MemberRequest, seen: PlayId | null)`, refusing `"stale-play" | "already-paused"`.
- `resumeRoom(deps: Deps, from: MemberRequest, seen: PlayId | null)`, refusing `"stale-play" | "not-paused"`.
- Each also refuses `"forbidden" | "room-ended" | "not-a-member"`. `seen` is the play on the owner's page, or null for none, and must be the current one.

- [ ] Write the tests.

```ts
test("a second tap on skip spares the next song", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await p.add(owner.id, "two");
  const seen = cur(p);
  expect(await skipSong(w.deps, p.from(owner.id), seen)).toEqual({ ok: true });
  expect(await skipSong(w.deps, p.from(owner.id), seen)).toEqual({ ok: false, reason: "stale-play" });
  expect(await pauseRoom(w.deps, p.from(owner.id), seen)).toEqual({ ok: false, reason: "stale-play" });
  expect(p.current?.entry.song.title).toBe("two");
});
test("skipping the last song stops the speaker", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await skipSong(w.deps, p.from(owner.id), cur(p));
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: null });
  const numbers = w.playback(PLAYER).map((command) => command.number);
  expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  expect(new Set(numbers).size).toBe(numbers.length);
});
```

```ts
test("a volume change that overtakes a skip still starts the right song once", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await p.add(owner.id, "two");
  const one = cur(p);
  const before = w.playback(PLAYER);
  await skipSong(w.deps, p.from(owner.id), one);
  await setVolume(w.deps, p.from(owner.id), 20);
  const [skip, volume, ...rest] = w.playback(PLAYER).slice(before.length);
  if (skip === undefined || volume === undefined) throw new Error("no commands");
  expect(rest).toEqual([]);
  expect(follow([...before, volume, skip, volume, skip])).toEqual({
    started: [one, cur(p)], playing: cur(p), isPaused: false, volume: 20,
  });
});
```

- [ ] Also prove: guests are refused each control; a song paused while loading keeps its 60-second deadline, and once confirmed stays paused; resuming after three failures with `seen: null` starts exactly one waiting song; while paused an added song waits and nothing is commanded; a paused song still held through a disconnection stays paused at its reported position, with no new deadline or `song-started`; a pause and a resume made while the speaker is away each reach it on return; a speaker that restarts while paused gets the play, its position and `isPaused: true`.
- [ ] Implement, verify, commit `feat: let the owner skip, pause and resume`.

### Task 14: Vote to skip

**Interfaces — Produces**

- `openVote(deps: Deps, from: MemberRequest, seen: PlayId)`, refusing what `Room.openVote` refuses.
- `castVote(deps: Deps, from: MemberRequest, seen: PlayId, choice: Choice)`, refusing what `Room.castVote` refuses.
- Each also refuses `"forbidden" | "room-ended" | "not-a-member"`; the owner is `forbidden`.

- [ ] Write the tests.

```ts
async function voting(): Promise<Party> {
  const p = await party();
  await p.join(ann);
  await p.join(ben);
  await p.add(ann.id, "one");
  await reportStarted(p.world.deps, p.player(), cur(p));
  expect(await openVote(p.world.deps, p.from(ann.id), cur(p))).toEqual({ ok: true });
  return p;
}
test("a ballot at the deadline is too late, even before the alarm", async () => {
  const p = await voting();
  const seen = cur(p);
  p.world.now += 30 * SECOND;
  expect(await castVote(p.world.deps, p.from(ben.id), seen, "skip")).toEqual({ ok: false, reason: "no-vote" });
  expect(cur(p)).toBe(seen);
  expect(await openVote(p.world.deps, p.from(ben.id), seen)).toEqual({ ok: false, reason: "already-kept" });
});
test("a majority skips at once and a late ballot spares what follows", async () => {
  const p = await voting();
  const w = p.world;
  const seen = cur(p);
  expect(await castVote(w.deps, p.from(ben.id), seen, "skip")).toEqual({ ok: true });
  expect(w.playback(PLAYER).at(-1)).toMatchObject({ play: null });
  await p.add(owner.id, "two");
  expect(await castVote(w.deps, p.from(ben.id), seen, "skip")).toEqual({ ok: false, reason: "no-vote" });
  expect(p.current?.entry.song.title).toBe("two");
});
test("a guest who reconnected by themselves still counts two hours later", async () => {
  const p = await party();
  const w = p.world;
  await p.join(ann);
  await p.join(ben);
  w.open.splice(w.open.findIndex((open) => open.person === ann.id), 1);
  await disconnectMember(w.deps, { room: p.room, person: ann.id, connection: connectionId("tab-sub-ann") });
  await p.openTab(ann);
  w.now += 2 * HOUR;
  await p.add(ben.id, "one");
  expect(await openVote(w.deps, p.from(ben.id), cur(p))).toEqual({ ok: true });
});
```

- [ ] Also prove: with one guest their view says `voteBlocked: "too-few-guests"`, null once a second guest joins, and `"already-kept"` after a failed vote; the owner cannot open or cast; one person on two tabs has one vote and can change it; owner skip, failure and natural end each cancel the vote; a ballot for the last play sent during a vote on the next is `stale-play` and leaves its totals alone; a member who returns when a vote is overdue and passes gets a view already showing the next song; views show totals, the deadline and only the reader's own choice.
- [ ] Implement, verify, commit `feat: vote to skip a song`.

### Task 15: Keep the music going

**Interfaces — Produces**

- `switchAutoQueue(deps: Deps, from: MemberRequest, isEnabled: boolean): Promise<Outcome<"forbidden" | "room-ended" | "not-a-member">>`
- Step 5 of the event order: if `wantsAutoPick`, `askAutoPick` with a new entry ID, save a `mix` lookup due in `LOOKUP_TIMEOUT_MS` and send `find-mix`.
- `receiveLookup` passes a mix answer to `offerAutoPick`, with no videos when it failed. A failed, late or unsuitable answer leaves `askedPick` set, so nothing is asked again until a person adds a song.

- [ ] Write the tests.

```ts
test("asks once for a mix, plays it, and stays quiet when the next is not answered", async () => {
  const p = await party();
  const w = p.world;
  const mixes = () => w.to(PLAYER).filter((message) => message.type === "find-mix");
  await p.add(owner.id, "one");
  expect(mixes()).toEqual([]);
  await reportStarted(w.deps, p.player(), cur(p));
  await reportPosition(w.deps, p.player(), { play: cur(p), seconds: 3, number: 1 });
  expect(mixes()).toHaveLength(1);
  await receiveLookup(w.deps, p.player(), { lookup: mixes()[0]?.lookup ?? entryId("none"), videos: [video("auto")] });
  expect(p.waiting).toEqual(["auto"]);
  await reportEnded(w.deps, p.player(), cur(p));
  expect(p.current?.entry.song.title).toBe("auto");
  await reportStarted(w.deps, p.player(), cur(p));
  await w.advance(10 * MINUTE);
  expect(mixes()).toHaveLength(2);
  expect(w.record(p.room).lookups).toEqual([]);
});
test("a person's song beats a pick that is on its way", async () => {
  const p = await party();
  const w = p.world;
  await p.add(owner.id, "one");
  await reportStarted(w.deps, p.player(), cur(p));
  const mix = w.to(PLAYER).find((message) => message.type === "find-mix");
  await p.add(owner.id, "two");
  await receiveLookup(w.deps, p.player(), { lookup: mix?.lookup ?? entryId("none"), videos: [video("auto")] });
  expect(p.waiting).toEqual(["two"]);
});
```

- [ ] Also prove: after a failed, an unsuitable and an expired mix, a person's next song leads to exactly one new `find-mix` once it has started and nothing waits; the owner removes an auto pick, a guest cannot, and moving one is `auto-pick`; a pick accepted while idle starts at once; a person's song replaces a waiting pick but not a playing one; the same answer counts after off then on, and not while off; unsuitable videos leave the room quiet; at 3 idle hours the pick is dropped and nothing is asked; waking does not accept an expired answer; a guest cannot switch it.
- [ ] Implement, verify, commit `feat: keep the music going with auto picks`.

### Task 16: The whole party

Test only. One test, through exported use cases, on a `World` that also holds a second room for another owner and player. After each step call `advance(0)`.

|Step|Do|Observe|
|---|---|---|
|pair|Offer and claim a code|speaker waits|
|open|Start twice, connect the speaker|same room, one `go-to-room`|
|join|Ann twice, Ben once|two guest `joined` entries|
|select|Ann finds and adds A, then B|one command for A, B waiting|
|start|Report A started|playing, no `find-mix` while B waits|
|vote|Ann opens, Ben keeps, 30 seconds pass|A kept, totals 1 and 1|
|lose|Disconnect the speaker|views show it offline, B waiting|
|return|Connect holding nothing, report A started|A from its position, one `song-started`|
|auto|End A, report B started, answer the mix with C, end B|C is current, one command for it|
|end|Owner ends|`room-ended` to all, no record, place and code free, second room's record unchanged|

- [ ] Write it. Repeat the scenario with, in turn: the add's save failing once and retried with the same command; every member request sent twice; Ben's page dead throughout; and every `playback` command delivered twice, and once more after the next one, to `follow`, which must start the same plays in the same order, each once, and end in the same state. Compare the final log's event types and the plays commanded; expect the same each time. In every run also check: `results` and `lookup-failed` went only to the page that asked; nothing was sent to the second room's pages or player; `lastActivityAt` did not move for player reports, wake-ups, passive reconnects or log reads.
- [ ] Record in the pull request the reads and writes `World.count` shows for a volume change (one read, one write, no log read) and for opening the log.
- [ ] Verify, commit `test: run a whole party through public actions`.

## Handoff

- [ ] Compare `git diff --stat origin/dev...HEAD` with the file map. No credentials, no network in tests.
- [ ] Prepare what section 5 of the specification asks for: IDs to tests, the party trace, a failed save, a lost delivery, access counts, changed domain files (`ids.ts`, `limits.ts`, `lookup-limit.ts`, `registry.ts`, `permissions.ts`) and the full `pnpm check` output with the new test count.
- [ ] List the adapters' obligations: verified identity and connection IDs; an opaque attempt key; link parsing (Task 9); atomic record, log and wake-up; one event at a time per room; calling `wakeRoom` and `wakeRegistry`; position reports numbered upwards within a connection; a player that follows the highest command number, leaves a play it already holds running, never restarts a finished play, answers "started" also for a song paused while loading, and drops its room on `room-ended`.
- [ ] Push and open an unmerged draft pull request against `dev`, referencing #45 without closing it. Acceptance and merge belong to the Architect and the Product Owner.
