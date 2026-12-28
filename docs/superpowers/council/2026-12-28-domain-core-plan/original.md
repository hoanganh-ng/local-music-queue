# Playback Check and Domain Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove that `yt-dlp` and `mpv` can play a room's music on headless Linux, then build and test the complete domain core.

**Architecture:** Covers build steps 1 and 2 of the design. The domain is a TypeScript package with no dependencies: classes for state that changes under rules, plain types for values, functions for stateless decisions. `Room` and `Registry` are the two outer classes; everything else lives inside one of them. Use cases, Cloudflare, the player and pages come in later plans.

**Tech Stack:** Node 24, pnpm 11, TypeScript 7.1.2, Vitest 5.1.2, Biome 2.6.12, dependency-cruiser 18.9.1.

**Spec:** `docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md`

## Global Constraints

- Read `AGENTS.md` and the documents it points to. Use glossary words for every name.
- `packages/core` has no runtime dependencies and never touches the clock, randomness, network or storage. Time, IDs and random bytes arrive as arguments.
- Expected refusals are returned as `{ ok: false, reason }`. A refusal leaves the object unchanged.
- Every class has private state, `toSnapshot()` returning plain JSON data, and `static restore(snapshot)`. Its tests include a round trip through `JSON.stringify`.
- 50 lines per function, 300 per file. Split by purpose, never to pass the limit.
- Tests come first, one entity at a time, named as the rule they prove. Import from the entity's own file.
- `EpochMs` is a `number` of milliseconds. Songs are measured in seconds.
- Every task ends with `pnpm check` passing and one commit, ending with the attribution line the session requires. Work on branch `feature/domain-core`, created from `dev` once `docs/project-rules` is merged.

Values from the design, all in `domain/limits.ts`:

| Constant | Value |
|---|---|
| `MAX_WAITING_PER_PERSON` | 5 |
| `MAX_OPEN_ROOMS` | 20 |
| `VOTE_LENGTH_MS` | 30 seconds |
| `VOTE_MINIMUM_SKIPS` | 2 |
| `VOTE_GUESTS_PER_SKIP` | 5 (one fifth) |
| `VOTE_COOLDOWN_MS` | 5 minutes |
| `SEEN_WINDOW_MS` | 1 hour |
| `START_TIMEOUT_MS` | 60 seconds |
| `FAILURES_BEFORE_PAUSE` | 3 |
| `RECENT_SONGS_AVOIDED` | 50 |
| `AUTO_PICK_MAX_SECONDS` | 600 |
| `AUTO_QUEUE_IDLE_MS` | 3 hours |
| `ROOM_INACTIVE_MS` | 12 hours |
| `PLAYER_AWAY_MS` | 4 hours |
| `PAIRING_CODE_LIFETIME_MS` | 10 minutes |

Values the design leaves open, chosen here: `SEED_POOL` 5 songs; `ROOM_CODE_LENGTH` 6; `PAIRING_CODE_LENGTH` 8; `MAX_WRONG_PAIRING_CODES` 5 and `MAX_WRONG_ROOM_CODES` 10 per person in `ATTEMPT_WINDOW_MS` 10 minutes; `DEFAULT_VOLUME` 100.

## Review Focus

Situations the design implies but does not spell out. Each has a test in the task named.

1. A guest removes or the owner moves a song at the moment it starts playing: refused as `not-waiting`, and no other song is touched. (Task 4)
2. A video has no known length: it plays, and its position keeps counting. (Task 5)
3. The player loses connection while a song is starting: that is not a song failure, and the 60 seconds begin again when it returns. (Task 9)
4. A guest types a code in lower case, with spaces or dashes: it is accepted. (Task 3)
5. A guest returns with a changed Google name: same person, new name, no second "joined" entry. (Task 8)

## Entities

| Entity | Kind | Responsible for | File |
|---|---|---|---|
| Song | type | One YouTube video as something to listen to; live streams cannot become songs | `song.ts` |
| Queue | class | Songs waiting: order, 5 per person, no duplicates, auto pick last | `queue.ts` |
| Play | class | One attempt to play one song: starting, playing, position | `play.ts` |
| PlayHistory | class | What was played or skipped; which songs seed auto picks | `play-history.ts` |
| Playback | class | Moving from waiting to playing; pause; repeated failures | `playback.ts` |
| SkipVote | class | One vote: who counts, totals, result | `skip-vote.ts` |
| Voting | class | When a vote may open; at most one at a time | `voting.ts` |
| Members | class | Who is here, their role, when last seen | `members.ts` |
| Room | class | One group and one speaker; owns all of the above | `room.ts` |
| Pairings | class | Pairing codes, and which player belongs to whom | `pairings.ts` |
| OpenRooms | class | Open rooms and codes: 20 in total, one per owner | `open-rooms.ts` |
| AttemptLimit | class | Counting wrong codes per person | `attempt-limit.ts` |
| Registry | class | Owns pairings and open rooms, and keeps them consistent | `registry.ts` |

The activity log is not a class. `Room` returns typed events, and a later plan stores the latest 500 separately, so a live room never carries its log. All paths are under `packages/core/src/domain/`; tests are under `packages/core/test/domain/` with the same name and `.test.ts`.

---

### Task 1: Playback check by hand

No app code. Needs a Linux machine with sound, and a person listening. This task can stop the whole plan.

**Files:**
- Create: `docs/checks/2026-12-28-playback.md`

- [ ] **Step 1: Install the tools.** The person runs `sudo apt install mpv`. Then, in an empty folder outside the repository:

```bash
curl -fLO https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp_linux
curl -fLO https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip
unzip deno-x86_64-unknown-linux-gnu.zip && chmod +x yt-dlp_linux && export PATH="$PWD:$PATH"
```

- [ ] **Step 2: Search.** `time yt-dlp_linux --flat-playlist --print "%(id)s | %(title)s | %(channel)s | %(duration)s | %(live_status)s" "ytsearch5:daft punk get lucky"`
Expected: 5 lines, each with ID, title and duration, in under 15 seconds.

- [ ] **Step 3: Read a mix**, using an ID from step 2. `time yt-dlp_linux --flat-playlist --playlist-end 25 --print "%(id)s | %(title)s | %(duration)s" "https://www.youtube.com/watch?v=ID&list=RDID"`
Expected: at least 10 different songs that fit the first one.

- [ ] **Step 4: Play without a screen.** For three different songs:

```bash
time env -u DISPLAY -u WAYLAND_DISPLAY mpv --no-video --length=10 \
  --script-opts=ytdl_hook-ytdl_path="$PWD/yt-dlp_linux" --ytdl-format=bestaudio \
  "https://www.youtube.com/watch?v=ID"
```

Expected: 10 seconds of clear sound each time. Elapsed time minus 10 is the silence between songs.

- [ ] **Step 5: Record** the date, tool versions, processor, commands, results and three silence times in `docs/checks/2026-12-28-playback.md`.

- [ ] **Step 6: Decide.** If search, mix or sound fails, stop and report to the Product Owner. If the silence is over 5 seconds, ask whether loading the next song early should enter the design. Otherwise commit: `docs: record playback check`.

---

### Task 2: Project setup

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.gitignore`, `.nvmrc`, `tsconfig.base.json`, `biome.json`, `.dependency-cruiser.cjs`, `packages/core/{package.json,tsconfig.json,tsconfig.test.json}`, `packages/core/src/index.ts`, `packages/core/src/domain/limits.ts`
- Modify: `docs/ARCHITECTURE.md`, `README.md`
- Test: `packages/core/test/domain/limits.test.ts`

**Interfaces:**
- Produces: `pnpm check`; every constant in Global Constraints, exported from `limits.ts`.

- [ ] **Step 1: Write the settings.** These were tested together on 2026-12-28.

`package.json`: name `local-music-queue`, private, `"type": "module"`, `"packageManager": "pnpm@11.4.0"`, `"engines": { "node": ">=24" }`, and scripts:

```json
{
  "check": "pnpm check:style && pnpm check:types && pnpm check:layers && pnpm test",
  "check:style": "biome ci",
  "check:types": "tsc -p packages/core && tsc -p packages/core/tsconfig.test.json",
  "check:layers": "depcruise --config .dependency-cruiser.cjs packages",
  "test": "vitest run",
  "fix": "biome check --write"
}
```

`pnpm-workspace.yaml`: packages `packages/*` and `apps/*`. `.nvmrc`: `24`. `.gitignore`: `node_modules/`, `dist/`, `.wrangler/`, `.env*`, `.dev.vars*`.

`tsconfig.base.json`:

```json
{
  "compilerOptions": {
    "strict": true, "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true, "target": "ES2023", "module": "ESNext",
    "moduleResolution": "Bundler", "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true, "noEmit": true, "skipLibCheck": true
  }
}
```

`packages/core/package.json`: name `@lmq/core`, private, version `0.0.0`, `"type": "module"`, `"exports": "./src/index.ts"`. Its `tsconfig.json` extends the base with `"lib": ["ES2023"], "types": []` and includes `src`. `tsconfig.test.json` is the same with `"types": ["node"]` and includes `src` and `test`.

`biome.json`:

```json
{
  "$schema": "./node_modules/@biomejs/biome/configuration_schema.json",
  "files": {"includes": ["packages/**/*.ts","apps/**/*.ts","apps/**/*.tsx"]},
  "formatter": {"indentStyle": "space", "lineWidth": 100},
  "linter": {"rules": {
    "suspicious": {"noExplicitAny":"error","noTsIgnore":"error"},
    "complexity": {"noExcessiveLinesPerFunction":{"level":"error","options":{"maxLines":50,"skipBlankLines":true}}},
    "style": {
      "noNonNullAssertion":"error","noDefaultExport":"error",
      "noExcessiveLinesPerFile":{"level":"error","options":{"maxLines":300,"skipBlankLines":true}},
      "useFilenamingConvention":{"level":"error","options":{"filenameCases":["kebab-case"]}},
      "useNamingConvention":{"level":"error","options":{"strictCase":false,"conventions":[
        {"selector":{"kind":"interface"},"match":"(?:I[a-z]|[A-HJ-Z]).*","formats":["PascalCase"]},
        {"selector":{"kind":"typeLike"},"formats":["PascalCase"]},
        {"selector":{"kind":"const","scope":"global"},"formats":["camelCase","CONSTANT_CASE","PascalCase"]},
        {"selector":{"kind":"objectLiteralProperty"},"match":".*"}
      ]}}
    }}},
  "overrides":[
    {"includes":["packages/core/src/**"],"linter":{"rules":{"style":{"noRestrictedGlobals":{"level":"error","options":{"deniedGlobals":{"Date":"Pass the time in as an argument."}}}}}}},
    {"includes":["**/test/**"],"linter":{"rules":{"complexity":{"noExcessiveLinesPerFunction":"off"},"style":{"noExcessiveLinesPerFile":"off"}}}}
  ]
}
```

`.dependency-cruiser.cjs`:

```js
const only = (name, from, allowed) => ({ name, severity: "error", from: { path: from }, to: { pathNot: allowed } });
module.exports = {
  forbidden: [
    only("domain-inward", "^packages/core/src/domain/", "^packages/core/src/domain/"),
    only("ports-inward", "^packages/core/src/ports/", "^packages/core/src/(ports|domain)/"),
    only("usecases-inward", "^packages/core/src/usecases/", "^packages/core/src/(usecases|ports|domain)/"),
    only("core-closed", "^packages/core/src/", "^packages/core/src/"),
    only("protocol-alone", "^packages/protocol/src/", "^packages/protocol/src/|node_modules"),
    { name: "apps-apart", severity: "error", from: { path: "^apps/([^/]+)/" }, to: { path: "^apps/", pathNot: "^apps/$1/" } },
    { name: "web-core-types-only", severity: "error", from: { path: "^apps/web/" }, to: { path: "^packages/core/", dependencyTypesNot: ["type-only"] } },
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
    { name: "resolvable", severity: "error", from: {}, to: { couldNotResolve: true } }
  ],
  options: { doNotFollow: { path: "node_modules" }, tsPreCompilationDeps: true, tsConfig: { fileName: "tsconfig.base.json" }, enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["import"], extensions: [".ts",".tsx",".js"] } }
};
```

- [ ] **Step 2: Install.** `pnpm add -Dw typescript@7.1.2 vitest@5.1.2 @biomejs/biome@2.6.12 dependency-cruiser@18.9.1 @types/node@24`

- [ ] **Step 3: Write the failing test**

```ts
test("matches the numbers in the approved design", () => {
  expect(MAX_WAITING_PER_PERSON).toBe(5);
  expect(MAX_OPEN_ROOMS).toBe(20);
  expect(VOTE_LENGTH_MS).toBe(30_000);
  expect(VOTE_COOLDOWN_MS).toBe(300_000);
  expect(START_TIMEOUT_MS).toBe(60_000);
  expect(ROOM_INACTIVE_MS).toBe(43_200_000);
});
```

- [ ] **Step 4: Run** `pnpm test`. Expected: FAIL, `limits.ts` not found.
- [ ] **Step 5: Create `limits.ts`** with every constant from Global Constraints. `index.ts` re-exports it.
- [ ] **Step 6: Run** `pnpm fix && pnpm check`. Expected: exit 0, 1 test passed.
- [ ] **Step 7: Prove each automatic rule.** Add each file below, run the command, see the named rule fail, delete the file.

| Temporary content | Command | Must report |
|---|---|---|
| `domain/x.ts` importing a value from a new `usecases/y.ts` | `check:layers` | `domain-inward` |
| `domain/x.ts` importing `node:fs` | `check:layers` | `core-closed` |
| `domain/x.ts` calling `fetch` and `setTimeout` | `check:types` | `Cannot find name` twice |
| `domain/x.ts` calling `Date.now()` | `check:style` | `noRestrictedGlobals` |
| `domain/x.ts` with `any`, `value!`, `// @ts-ignore`, a default export, `interface IThing` | `check:style` | `noExplicitAny`, `noNonNullAssertion`, `noTsIgnore`, `noDefaultExport`, `useNamingConvention` |
| `domain/bad_name.ts` | `check:style` | `useFilenamingConvention` |
| A 60-line function; a 320-line file | `check:style` | `noExcessiveLinesPerFunction`; `noExcessiveLinesPerFile` |

App and page component rules are proved the same way when the first app is created.

- [ ] **Step 8: Document.** Copy the Entities table and the activity log paragraph from this plan into a new "Entities" section in `docs/ARCHITECTURE.md`, before "Domain". In `README.md`, set the status to "Domain core in progress" and give `pnpm install` and `pnpm check`.
- [ ] **Step 9: Commit** `chore: set up project and automatic rules`

---

### Task 3: Basic values

**Files:**
- Create: `outcome.ts`, `ids.ts`, `song.ts`, `code.ts`; `packages/core/test/domain/builders.ts`
- Test: `song.test.ts`, `code.test.ts`

**Interfaces:**
- Produces:

```ts
// outcome.ts
type Refused<Reason extends string> = { readonly ok: false; readonly reason: Reason };
type Outcome<Reason extends string, Value extends object = object> =
  | ({ readonly ok: true } & Value) | Refused<Reason>;
function refuse<Reason extends string>(reason: Reason): Refused<Reason>;

// ids.ts: branded strings, each with a constructor of the same name in camelCase
type PersonId; type RoomId; type PlayId; type EntryId; type PlayerId;
type EpochMs = number;

// song.ts
type VideoId; // branded string
function parseVideoId(text: string): VideoId | null;
type Song = { readonly videoId: VideoId; readonly title: string;
  readonly channel: string; readonly durationSeconds: number | null };
type FoundVideo = Song & { readonly isLive: boolean };
function toSong(video: FoundVideo): Outcome<"live-stream", { readonly song: Song }>;

// code.ts
type Code; // branded string, used for room codes and pairing codes
function makeCode(randomBytes: Uint8Array, length: number): Code | null;
function parseCode(typed: string, length: number): Code | null;

// builders.ts, for tests only
function aSong(name: string, changes?: Partial<Song>): Song; // same name, same videoId
function roundTrip<T>(value: T): T; // through JSON
const T0: EpochMs; const SECOND: number; const MINUTE: number; const HOUR: number;
```

- [ ] **Step 1: Write the failing tests**

```ts
test("accepts an 11-character video ID", () => expect(parseVideoId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ"));
test.each(["", "short", "dQw4w9WgXcQ1", "dQw4w9WgXc ", "../etc/passw"])(
  "refuses %j as a video ID", (text) => expect(parseVideoId(text)).toBeNull());
test("refuses a live stream", () =>
  expect(toSong({ ...aSong("a"), isLive: true })).toEqual({ ok: false, reason: "live-stream" }));
test("a song carries no live flag", () =>
  expect(toSong({ ...aSong("a"), isLive: false })).toEqual({ ok: true, song: aSong("a") }));

test("makes a code without look-alike characters", () =>
  expect(makeCode(Uint8Array.from({ length: 31 }, (_, i) => i), 31)).toBe("23456789ABCDEFGHJKMNPQRSTUVWXYZ"));
test("ignores bytes that would make some characters likelier", () =>
  expect(makeCode(Uint8Array.of(248, 255, 0, 1), 2)).toBe("23"));
test("makes no code from too few usable bytes", () => expect(makeCode(Uint8Array.of(248, 0), 2)).toBeNull());
test("accepts a code in lower case with spaces and dashes", () => expect(parseCode(" abc-2 3d ", 6)).toBe("ABC23D"));
test.each(["ABC23", "ABC2340", "ABC23O", ""])("refuses %j as a code", (typed) => expect(parseCode(typed, 6)).toBeNull());
```

- [ ] **Step 2: Run** `pnpm test`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.** Alphabet: `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31 characters, no 0, O, 1, I, L). `makeCode` skips bytes of 248 or more, then uses `byte % 31`.
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add songs, IDs and codes`

---

### Task 4: Queue

**Files:** Create `queue.ts`. Test: `queue.test.ts`.

**Interfaces:**
- Consumes: Task 3.
- Produces:

```ts
type QueueEntry = { readonly id: EntryId; readonly song: Song; readonly addedBy: PersonId | "auto" };
type QueueSnapshot = { readonly entries: readonly QueueEntry[] };
class Queue {
  static empty(): Queue;
  static restore(snapshot: QueueSnapshot): Queue;
  toSnapshot(): QueueSnapshot;
  get entries(): readonly QueueEntry[]; // people's songs in playing order, then the auto pick
  get hasPersonSong(): boolean;
  get autoPick(): QueueEntry | null;
  find(id: EntryId): QueueEntry | null;
  add(entry: { id: EntryId; song: Song; addedBy: PersonId }): Outcome<"limit-reached" | "already-waiting">;
  offerAutoPick(id: EntryId, song: Song): Outcome<"not-needed">;
  dropAutoPick(): void;
  remove(id: EntryId): Outcome<"not-waiting", { readonly entry: QueueEntry }>;
  move(id: EntryId, toIndex: number): Outcome<"not-waiting" | "auto-pick">;
  takeNext(): QueueEntry | null;
}
```

- [ ] **Step 1: Write the failing tests.** `titles(queue)` maps entries to song titles; `add(queue, "a", ana)` adds `aSong("a")` with entry ID `"a"`.

```ts
test("plays songs in the order added", () => { add(q, "a", ana); add(q, "b", ben); expect(q.takeNext()?.id).toBe("a"); expect(q.takeNext()?.id).toBe("b"); expect(q.takeNext()).toBeNull(); });
test("refuses a sixth waiting song from the same person", () => {
  for (const n of ["1", "2", "3", "4", "5"]) add(q, n, ana);
  expect(add(q, "6", ana)).toEqual({ ok: false, reason: "limit-reached" });
  expect(q.entries).toHaveLength(5);
  expect(add(q, "7", ben).ok).toBe(true);
});
test("opens a slot when a song starts", () => { for (const n of ["1", "2", "3", "4", "5"]) add(q, n, ana); q.takeNext(); expect(add(q, "6", ana).ok).toBe(true); });
test("refuses a song that is already waiting", () => { add(q, "a", ana); expect(q.add({ id: entryId("other"), song: aSong("a"), addedBy: ben })).toEqual({ ok: false, reason: "already-waiting" }); });
test("an auto pick gives way to a person's song, even the same one", () => { q.offerAutoPick(entryId("x"), aSong("a")); expect(add(q, "a", ana).ok).toBe(true); expect(q.autoPick).toBeNull(); expect(titles(q)).toEqual(["a"]); });
test("a refused song changes nothing", () => { for (const n of ["1", "2", "3", "4", "5"]) add(q, n, ana); const before = q.toSnapshot(); add(q, "6", ana); expect(q.toSnapshot()).toEqual(before); });
test("takes no auto pick while a person's song or another pick waits", () => { add(q, "a", ana); expect(q.offerAutoPick(entryId("x"), aSong("x"))).toEqual({ ok: false, reason: "not-needed" }); q.takeNext(); expect(q.offerAutoPick(entryId("x"), aSong("x")).ok).toBe(true); expect(q.offerAutoPick(entryId("y"), aSong("y")).ok).toBe(false); });
test("moves a song, treating a position past the end as last", () => { add(q, "a", ana); add(q, "b", ana); add(q, "c", ana); q.move(entryId("a"), 99); expect(titles(q)).toEqual(["b", "c", "a"]); q.move(entryId("a"), -1); expect(titles(q)).toEqual(["a", "b", "c"]); });
test("does not move an auto pick", () => { q.offerAutoPick(entryId("x"), aSong("x")); expect(q.move(entryId("x"), 0)).toEqual({ ok: false, reason: "auto-pick" }); });
test("a song that just started can no longer be removed or moved", () => {
  add(q, "a", ana); add(q, "b", ben); q.takeNext();
  expect(q.remove(entryId("a"))).toEqual({ ok: false, reason: "not-waiting" });
  expect(q.move(entryId("a"), 1)).toEqual({ ok: false, reason: "not-waiting" });
  expect(titles(q)).toEqual(["b"]);
});
test("survives being saved and restored", () => { add(q, "a", ana); expect(Queue.restore(roundTrip(q.toSnapshot())).toSnapshot()).toEqual(q.toSnapshot()); });
```

- [ ] **Step 2: Run** `pnpm test queue`. Expected: FAIL.
- [ ] **Step 3: Implement `Queue`.** Check the limit before the duplicate.
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add queue rules`

---

### Task 5: Play

**Files:** Create `play.ts`. Test: `play.test.ts`.

**Interfaces:**
- Consumes: `QueueEntry`, IDs, `START_TIMEOUT_MS`.
- Produces:

```ts
type PlaySnapshot = { readonly id: PlayId; readonly entry: QueueEntry; readonly status: "starting" | "playing";
  readonly isPaused: boolean; readonly positionSeconds: number; readonly measuredAt: EpochMs };
class Play {
  static request(id: PlayId, entry: QueueEntry, now: EpochMs): Play;
  static restore(snapshot: PlaySnapshot): Play;
  toSnapshot(): PlaySnapshot;
  get id(): PlayId; get entry(): QueueEntry; get status(): "starting" | "playing"; get isPaused(): boolean;
  get startDeadline(): EpochMs | null; // null once playing
  confirmStarted(now: EpochMs): void;  // no effect if already playing
  renewRequest(now: EpochMs): void;    // restarts the deadline while starting
  pause(now: EpochMs): void; resume(now: EpochMs): void;
  positionSeconds(now: EpochMs): number;
  correctPosition(seconds: number, now: EpochMs): void;
}
```

- [ ] **Step 1: Write the failing tests**

```ts
test("does not advance until sound is confirmed", () => { const p = request(T0); expect(p.positionSeconds(T0 + 20 * SECOND)).toBe(0); p.confirmStarted(T0 + 20 * SECOND); expect(p.positionSeconds(T0 + 25 * SECOND)).toBe(5); });
test("must start within 60 seconds", () => { const p = request(T0); expect(p.startDeadline).toBe(T0 + 60 * SECOND); p.confirmStarted(T0 + SECOND); expect(p.startDeadline).toBeNull(); });
test("a repeated start report does not reset the position", () => { const p = started(T0); p.confirmStarted(T0 + 9 * SECOND); expect(p.positionSeconds(T0 + 10 * SECOND)).toBe(10); });
test("stands still while paused", () => { const p = started(T0); p.pause(T0 + 5 * SECOND); expect(p.positionSeconds(T0 + HOUR)).toBe(5); p.resume(T0 + HOUR); expect(p.positionSeconds(T0 + HOUR + SECOND)).toBe(6); });
test("stays paused if sound arrives after a pause", () => { const p = request(T0); p.pause(T0 + SECOND); p.confirmStarted(T0 + 2 * SECOND); expect(p.positionSeconds(T0 + MINUTE)).toBe(0); });
test("never passes the end or goes below zero", () => { const p = started(T0, { durationSeconds: 100 }); expect(p.positionSeconds(T0 + HOUR)).toBe(100); expect(p.positionSeconds(T0 - SECOND)).toBe(0); });
test("keeps counting when the length is unknown", () => expect(started(T0, { durationSeconds: null }).positionSeconds(T0 + HOUR)).toBe(3600));
test("follows the position the player reports", () => { const p = started(T0); p.correctPosition(42, T0 + MINUTE); expect(p.positionSeconds(T0 + MINUTE + SECOND)).toBe(43); });
test("survives being saved and restored", () => { const p = started(T0); expect(Play.restore(roundTrip(p.toSnapshot())).positionSeconds(T0 + SECOND)).toBe(1); });
```

- [ ] **Step 2: Run** `pnpm test play`. Expected: FAIL.
- [ ] **Step 3: Implement `Play`.**
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add play position and start deadline`

---

### Task 6: Play history, auto pick and playback

**Files:** Create `play-history.ts` (with `chooseAutoPick`), `playback.ts`. Test: `play-history.test.ts`, `playback.test.ts`.

**Interfaces:**
- Consumes: `Queue`, `Play`, limits.
- Produces:

```ts
type PlayHistorySnapshot = { readonly recent: readonly VideoId[]; readonly rejected: readonly VideoId[];
  readonly seeds: readonly VideoId[]; readonly nextSeedIndex: number };
class PlayHistory {
  static empty(): PlayHistory; static restore(s: PlayHistorySnapshot): PlayHistory; toSnapshot(): PlayHistorySnapshot;
  recordRequested(id: VideoId): void;    // last 50 are avoided
  recordStarted(entry: QueueEntry): void; // a person's song becomes a seed, unless rejected
  recordRejected(id: VideoId): void;     // skipped, or removed as an auto pick; also stops being a seed
  avoids(id: VideoId): boolean;
  get hasSeed(): boolean;
  takeSeed(): VideoId | null;            // rotates through the latest 5
}
function chooseAutoPick(candidates: readonly FoundVideo[], history: PlayHistory): Song | null; // first suitable

type PauseReason = "owner" | "failures";
type PlaybackSnapshot = { readonly queue: QueueSnapshot; readonly history: PlayHistorySnapshot;
  readonly current: PlaySnapshot | null; readonly pausedBecause: PauseReason | null; readonly failuresInARow: number };
class Playback {
  static empty(): Playback; static restore(s: PlaybackSnapshot): Playback; toSnapshot(): PlaybackSnapshot;
  readonly queue: Queue; readonly history: PlayHistory;
  get current(): Play | null; get pausedBecause(): PauseReason | null;
  startNext(id: PlayId, now: EpochMs): Play | null; // null if something is current, paused, or nothing waits
  confirmStarted(id: PlayId, now: EpochMs): Outcome<"stale-play">; // "stale-play" also if already playing
  finish(id: PlayId, how: "ended" | "skipped" | "failed"): Outcome<"stale-play", { readonly entry: QueueEntry; readonly pausedAfterFailures: boolean }>;
  pause(now: EpochMs): Outcome<"already-paused">;
  resume(now: EpochMs): Outcome<"not-paused">;
}
```

- [ ] **Step 1: Write the failing tests**

```ts
// play-history.test.ts
test("avoids the last 50 songs played, then forgets the oldest", () => { for (let i = 0; i < 51; i++) h.recordRequested(aSong(`s${i}`).videoId); expect(h.avoids(aSong("s0").videoId)).toBe(false); expect(h.avoids(aSong("s1").videoId)).toBe(true); });
test("never picks a skipped song again, however long ago", () => { h.recordRejected(aSong("a").videoId); for (let i = 0; i < 60; i++) h.recordRequested(aSong(`s${i}`).videoId); expect(h.avoids(aSong("a").videoId)).toBe(true); });
test("rotates seeds among people's songs", () => { h.recordStarted(entry("a", ana)); h.recordStarted(entry("b", ben)); expect([h.takeSeed(), h.takeSeed(), h.takeSeed()]).toEqual([aSong("a").videoId, aSong("b").videoId, aSong("a").videoId]); });
test("auto picks and skipped songs are not seeds", () => { h.recordStarted(entry("x", "auto")); h.recordStarted(entry("a", ana)); h.recordRejected(aSong("a").videoId); expect(h.hasSeed).toBe(false); expect(h.takeSeed()).toBeNull(); });
test("picks the first suitable song", () => {
  h.recordRequested(aSong("played").videoId);
  const found = (name: string, changes = {}) => ({ ...aSong(name), isLive: false, ...changes });
  expect(chooseAutoPick([found("played"), found("live", { isLive: true }), found("long", { durationSeconds: 601 }), found("unknown", { durationSeconds: null }), found("ok", { durationSeconds: 600 })], h)?.title).toBe("ok");
  expect(chooseAutoPick([found("played")], h)).toBeNull();
});

// playback.test.ts
test("starts one song at a time", () => { add("a"); add("b"); expect(pb.startNext(playId("1"), T0)?.entry.id).toBe("a"); expect(pb.startNext(playId("2"), T0)).toBeNull(); expect(pb.queue.entries).toHaveLength(1); });
test("a repeated or late end report never uses up another song", () => {
  add("a"); add("b"); add("c"); pb.startNext(playId("1"), T0);
  expect(pb.finish(playId("1"), "ended").ok).toBe(true);
  pb.startNext(playId("2"), T0);
  expect(pb.finish(playId("1"), "ended")).toEqual({ ok: false, reason: "stale-play" });
  expect(pb.current?.id).toBe("2"); expect(pb.queue.entries).toHaveLength(1);
});
test("pauses itself after 3 failures in a row and keeps waiting songs", () => {
  ["a", "b", "c", "d"].forEach(add); fail("1"); fail("2"); expect(pb.pausedBecause).toBeNull(); fail("3");
  expect(pb.pausedBecause).toBe("failures"); expect(pb.startNext(playId("4"), T0)).toBeNull(); expect(pb.queue.entries).toHaveLength(1);
});
test("a successful start resets the failure count", () => { ["a", "b", "c", "d", "e"].forEach(add); fail("1"); fail("2"); play("3"); pb.finish(playId("3"), "ended"); fail("4"); fail("5"); expect(pb.pausedBecause).toBeNull(); });
test("resume resets the failure count and lets the next song start", () => { ["a", "b", "c", "d", "e"].forEach(add); fail("1"); fail("2"); fail("3"); pb.resume(T0); expect(pb.startNext(playId("4"), T0)).not.toBeNull(); pb.finish(playId("4"), "failed"); expect(pb.pausedBecause).toBeNull(); });
test("skipping while paused starts nothing until resumed", () => { add("a"); add("b"); play("1"); pb.pause(T0); pb.finish(playId("1"), "skipped"); expect(pb.startNext(playId("2"), T0)).toBeNull(); pb.resume(T0); expect(pb.startNext(playId("2"), T0)?.entry.id).toBe("b"); });
test("a skipped song is not picked again", () => { add("a"); play("1"); pb.finish(playId("1"), "skipped"); expect(pb.history.avoids(aSong("a").videoId)).toBe(true); expect(pb.history.hasSeed).toBe(false); });
test("survives being saved and restored mid-song", () => { add("a"); add("b"); play("1"); expect(Playback.restore(roundTrip(pb.toSnapshot())).toSnapshot()).toEqual(pb.toSnapshot()); });
```

`add(name)` adds a song by Ana. `play(id)` starts the next song and confirms it. `fail(id)` starts the next song and finishes it as failed.

- [ ] **Step 2: Run** `pnpm test play`. Expected: FAIL.
- [ ] **Step 3: Implement.** `startNext` calls `recordRequested`; `confirmStarted` calls `recordStarted`; finishing as `skipped` calls `recordRejected`. Pause and resume also pause and resume the current play.
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add playback and auto pick rules`

---

### Task 7: Skip vote

**Files:** Create `skip-vote.ts`, `voting.ts`. Test: `skip-vote.test.ts`, `voting.test.ts`.

**Interfaces:**
- Produces:

```ts
type Choice = "skip" | "keep";
type VoteTotals = { readonly skip: number; readonly keep: number };
type SkipVoteSnapshot = { readonly playId: PlayId; readonly closesAt: EpochMs;
  readonly guests: readonly PersonId[]; readonly choices: readonly (readonly [PersonId, Choice])[] };
class SkipVote {
  static open(vote: { playId: PlayId; openedBy: PersonId; guests: readonly PersonId[]; now: EpochMs }): SkipVote;
  static restore(s: SkipVoteSnapshot): SkipVote; toSnapshot(): SkipVoteSnapshot;
  get playId(): PlayId; get closesAt(): EpochMs; get totals(): VoteTotals;
  countGuest(id: PersonId): void; // a guest arrived during the vote
  choiceOf(id: PersonId): Choice | null;
  cast(id: PersonId, choice: Choice, now: EpochMs): Outcome<"vote-closed">;
  result(now: EpochMs): "open" | Choice;
}
function skipsNeeded(guestCount: number): number;

type VotingSnapshot = { readonly current: SkipVoteSnapshot | null; readonly keptPlayId: PlayId | null;
  readonly openedAt: readonly (readonly [PersonId, EpochMs])[] };
class Voting {
  static empty(): Voting; static restore(s: VotingSnapshot): Voting; toSnapshot(): VotingSnapshot;
  get current(): SkipVote | null;
  open(vote: { playId: PlayId; openedBy: PersonId; guests: readonly PersonId[]; now: EpochMs }):
    Outcome<"vote-running" | "already-kept" | "too-few-guests" | "opened-recently">;
  settle(now: EpochMs): { readonly result: Choice; readonly playId: PlayId; readonly totals: VoteTotals } | null;
  cancel(): void;
}
```

- [ ] **Step 1: Write the failing tests.** `voteOf(guestCount, skips, keeps)` opens a vote with that many guests, opener included in `skips`.

```ts
test.each([[2, 2], [10, 2], [11, 3], [20, 4], [21, 5]])("%i guests need %i skips", (guests, needed) => expect(skipsNeeded(guests)).toBe(needed));
test.each([
  [20, 4, 1, "skip"], [20, 4, 5, "keep"], [20, 3, 0, "keep"], [20, 4, 4, "keep"], [6, 1, 0, "keep"],
] as const)("%i guests, %i skip, %i keep: %s when time runs out", (guests, skips, keeps, result) => {
  const vote = voteOf(guests, skips, keeps);
  expect(vote.result(T0 + 30 * SECOND - 1)).toBe("open"); expect(vote.result(T0 + 30 * SECOND)).toBe(result);
});
test("closes early once more than half of guests want to skip", () => { expect(voteOf(6, 3, 0).result(T0)).toBe("open"); expect(voteOf(6, 4, 0).result(T0)).toBe("skip"); });
test("opening a vote counts as a skip", () => expect(voteOf(5, 1, 0).totals).toEqual({ skip: 1, keep: 0 }));
test("a changed vote is counted once", () => { const v = voteOf(5, 1, 0); v.cast(guest(0), "keep", T0); expect(v.totals).toEqual({ skip: 0, keep: 1 }); });
test("guests arriving during the vote raise the count, once each", () => { const v = voteOf(5, 3, 0); expect(v.result(T0)).toBe("skip"); v.countGuest(guest(8)); v.countGuest(guest(8)); expect(v.toSnapshot().guests).toHaveLength(6); expect(v.result(T0)).toBe("open"); });
test("takes no votes after time runs out", () => expect(voteOf(5, 1, 0).cast(guest(1), "skip", T0 + 30 * SECOND)).toEqual({ ok: false, reason: "vote-closed" }));

test("runs one vote at a time", () => { open(ana, T0); expect(open(ben, T0)).toEqual({ ok: false, reason: "vote-running" }); });
test("needs at least 2 guests", () => expect(v.open({ playId: play1, openedBy: ana, guests: [ana], now: T0 })).toEqual({ ok: false, reason: "too-few-guests" }));
test("a play that was kept cannot be voted on again", () => { open(ana, T0); expect(v.settle(T0 + 30 * SECOND)?.result).toBe("keep"); expect(open(ben, T0 + MINUTE)).toEqual({ ok: false, reason: "already-kept" }); expect(open(ben, T0 + MINUTE, play2).ok).toBe(true); });
test("a guest opens at most one vote every 5 minutes, even if it was cancelled", () => { open(ana, T0); v.cancel(); expect(open(ana, T0 + 5 * MINUTE - 1, play2)).toEqual({ ok: false, reason: "opened-recently" }); expect(open(ana, T0 + 5 * MINUTE, play2).ok).toBe(true); });
test("settles nothing while a vote is open or none exists", () => { expect(v.settle(T0)).toBeNull(); open(ana, T0); expect(v.settle(T0)).toBeNull(); });
test("survives being saved and restored", () => { open(ana, T0); expect(Voting.restore(roundTrip(v.toSnapshot())).toSnapshot()).toEqual(v.toSnapshot()); });
```

- [ ] **Step 2: Run** `pnpm test vot`. Expected: FAIL.
- [ ] **Step 3: Implement.** `skipsNeeded` is the larger of 2 and one fifth of guests rounded up. The guest list is a set: opening and casting add the voter to it. Refusal order in `open` is the order listed in its type.
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add skip vote rules`

---

### Task 8: Members and permissions

**Files:** Create `members.ts`, `permissions.ts`. Test: `members.test.ts`, `permissions.test.ts`.

**Interfaces:**
- Produces:

```ts
type Role = "owner" | "guest";
type Profile = { readonly id: PersonId; readonly name: string; readonly picture: string | null };
type Member = Profile & { readonly role: Role; readonly isHere: boolean; readonly lastSeenAt: EpochMs };
type MembersSnapshot = { readonly ownerId: PersonId; readonly members: readonly Member[] };
class Members {
  static of(ownerId: PersonId): Members; static restore(s: MembersSnapshot): Members; toSnapshot(): MembersSnapshot;
  get all(): readonly Member[];
  arrive(profile: Profile, now: EpochMs): { readonly isFirstTime: boolean };
  leave(id: PersonId, now: EpochMs): void; // the caller reports this when the person's last page closes
  roleOf(id: PersonId): Role | null;       // null for someone who never joined
  guestsSeen(now: EpochMs): readonly PersonId[];
}
type Action = "search" | "add-song" | "remove-any-song" | "skip-directly" | "vote" | "move-song"
  | "control-playback" | "switch-auto-queue" | "end-room"; // control-playback: pause, resume, volume
function isAllowed(role: Role, action: Action): boolean;
function mayRemove(role: Role, by: PersonId, entry: QueueEntry): boolean;
```

- [ ] **Step 1: Write the failing tests**

```ts
test("someone who returns is the same person, with their current name", () => { m.arrive({ ...ben, name: "Ben" }, T0); m.leave(ben.id, T0); expect(m.arrive({ ...ben, name: "Benny" }, T0 + HOUR)).toEqual({ isFirstTime: false }); expect(m.all).toHaveLength(1); expect(m.all[0]?.name).toBe("Benny"); });
test("a guest who left counts as seen for one hour", () => { m.arrive(ben, T0); m.leave(ben.id, T0); expect(m.guestsSeen(T0 + HOUR)).toEqual([ben.id]); expect(m.guestsSeen(T0 + HOUR + 1)).toEqual([]); });
test("a guest who is still here counts however long ago they arrived", () => { m.arrive(ben, T0); expect(m.guestsSeen(T0 + 5 * HOUR)).toEqual([ben.id]); });
test("the owner is not counted as a guest", () => { m.arrive(owner, T0); expect(m.guestsSeen(T0)).toEqual([]); expect(m.roleOf(owner.id)).toBe("owner"); });
test("a stranger has no role", () => expect(m.roleOf(personId("stranger"))).toBeNull());
test("survives being saved and restored", () => { m.arrive(ben, T0); expect(Members.restore(roundTrip(m.toSnapshot())).toSnapshot()).toEqual(m.toSnapshot()); });

test.each([
  ["search", true, true], ["add-song", true, true], ["remove-any-song", false, true], ["skip-directly", false, true], ["vote", true, false],
  ["move-song", false, true], ["control-playback", false, true], ["switch-auto-queue", false, true], ["end-room", false, true],
] as const)("%s: guest %s, owner %s", (action, guest, own) => { expect(isAllowed("guest", action)).toBe(guest); expect(isAllowed("owner", action)).toBe(own); });
test("guests remove only their own songs", () => { expect(mayRemove("guest", ben.id, entry("a", ben.id))).toBe(true); expect(mayRemove("guest", ben.id, entry("a", ana.id))).toBe(false); expect(mayRemove("guest", ben.id, entry("a", "auto"))).toBe(false); expect(mayRemove("owner", owner.id, entry("a", ben.id))).toBe(true); });
```

- [ ] **Step 2: Run** `pnpm test members permissions`. Expected: FAIL.
- [ ] **Step 3: Implement.** `permissions.ts` is one table read by `isAllowed`.
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add members and permissions`

---

### Task 9: Room

**Files:** Create `room-event.ts`, `room.ts`, `room-schedule.ts`. Test: `room-songs.test.ts`, `room-voting.test.ts`, `room-time.test.ts`.

**Interfaces:**
- Consumes: Tasks 3 to 8.
- Produces. Use cases check permissions before calling a method; `Room` assumes `by` is a member.

```ts
// room-event.ts: what the activity log and pages can say happened
type EndReason = "owner-ended" | "player-away" | "inactive";
type RoomEvent =
  | { readonly type: "joined"; readonly person: PersonId }
  | { readonly type: "song-added" | "song-removed" | "song-moved"; readonly entry: QueueEntry; readonly by: PersonId }
  | { readonly type: "auto-picked" | "song-started"; readonly entry: QueueEntry }
  | { readonly type: "song-skipped"; readonly entry: QueueEntry; readonly by: PersonId | "vote" }
  | { readonly type: "song-failed"; readonly entry: QueueEntry; readonly why: string }
  | { readonly type: "paused" | "resumed" | "vote-opened"; readonly by: PersonId }
  | { readonly type: "vote-closed"; readonly result: Choice; readonly totals: VoteTotals }
  | { readonly type: "auto-queue-switched"; readonly enabled: boolean; readonly by: PersonId }
  | { readonly type: "auto-queue-rested" | "auto-queue-woke" | "paused-after-failures" | "player-lost" | "player-returned" };
type Events = { readonly events: readonly RoomEvent[] };

type RoomSnapshot = { readonly id: RoomId; readonly code: Code; readonly members: MembersSnapshot;
  readonly playback: PlaybackSnapshot; readonly voting: VotingSnapshot; readonly volume: number;
  readonly autoQueue: { readonly isEnabled: boolean; readonly isResting: boolean };
  readonly lastActivityAt: EpochMs; readonly playerLostAt: EpochMs | null };

class Room {
  static open(room: { id: RoomId; code: Code; ownerId: PersonId; now: EpochMs }): Room;
  static restore(s: RoomSnapshot): Room; toSnapshot(): RoomSnapshot;
  get members(): Members; get playback(): Playback; get voting(): Voting; // for reading only

  // People. Each of these is human activity.
  arrive(profile: Profile, now: EpochMs): Events;
  addSong(add: { entryId: EntryId; song: Song; by: PersonId; now: EpochMs }): Outcome<"limit-reached" | "already-waiting", Events>;
  removeSong(id: EntryId, by: PersonId, now: EpochMs): Outcome<"not-waiting", Events>;
  moveSong(id: EntryId, toIndex: number, by: PersonId, now: EpochMs): Outcome<"not-waiting" | "auto-pick", Events>;
  skip(by: PersonId, now: EpochMs): Outcome<"nothing-playing", Events>;
  pause(by: PersonId, now: EpochMs): Outcome<"already-paused", Events>;
  resume(by: PersonId, now: EpochMs): Outcome<"not-paused", Events>;
  setVolume(percent: number, now: EpochMs): Outcome<"out-of-range", Events>; // whole numbers 0 to 100
  switchAutoQueue(isEnabled: boolean, by: PersonId, now: EpochMs): Events;
  openVote(by: PersonId, now: EpochMs): Outcome<"nothing-playing" | "vote-running" | "already-kept" | "too-few-guests" | "opened-recently", Events>;
  castVote(by: PersonId, choice: Choice, now: EpochMs): Outcome<"no-vote" | "vote-closed", Events>;

  // Not human activity.
  leave(id: PersonId, now: EpochMs): void;
  startNext(id: PlayId, now: EpochMs): Play | null; // also null while the player is away
  reportStarted(id: PlayId, now: EpochMs): Events;  // reports about an earlier play return no events
  reportEnded(id: PlayId): Events;
  reportFailed(id: PlayId, why: string): Events;
  reportPosition(id: PlayId, seconds: number, now: EpochMs): void;
  playerLost(now: EpochMs): Events; playerReturned(now: EpochMs): Events;
  get wantsAutoPick(): boolean;
  offerAutoPick(id: EntryId, candidates: readonly FoundVideo[]): Outcome<"not-needed" | "nothing-suitable", Events>;

  // Time. The caller sets one alarm for nextWakeAt and calls tick when it fires.
  get nextWakeAt(): EpochMs;
  tick(now: EpochMs): Events & { readonly ended: Exclude<EndReason, "owner-ended"> | null };
}
```

Rules this class adds:
- `wantsAutoPick` is true when auto queue is on and awake, the player is present, the room is not paused after failures, nothing waits, and a seed exists. The caller takes the seed from `playback.history`.
- A refused action does not count as human activity, because a refusal changes nothing. Opening the page always counts.
- When a play finishes in any way, its vote is cancelled.
- When switched on, auto queue rests after 3 hours without human activity and drops its waiting pick. Any human activity wakes it. Switching it off also drops the pick.
- An auto pick the owner removes is recorded as rejected.
- While the player is away, the 60-second start deadline does not apply. Its return calls `renewRequest`.
- `tick` applies whatever is due, in this order: room end, start timeout (fails with `why: "no answer from the player"`), vote result, auto queue rest. Calling it early or twice does no harm.
- `room-schedule.ts` holds the function that finds the earliest due time.

- [ ] **Step 1: Write the failing song tests.** `room` is opened at `T0` with the owner, Ana and Ben present. `types(result)` lists event types. `addOnly("a")` adds a song by Ana. `start("1")` calls `startNext` with play ID `"1"`. `play("a")` does both with ID `"a"` and confirms it.

```ts
test("logs a person joining only the first time", () => { expect(types(room.arrive(cat, T0))).toEqual(["joined"]); room.leave(cat.id, T0); expect(types(room.arrive(cat, T0))).toEqual([]); });
test("says who skipped a song", () => { play("a"); const r = room.skip(owner.id, T0); expect(r.ok && r.events).toMatchObject([{ type: "song-skipped", by: owner.id }]); expect(room.playback.current).toBeNull(); });
test("a late report about an earlier play changes nothing", () => { play("a"); room.reportEnded(playId("a")); play("b"); const before = room.toSnapshot(); expect(room.reportEnded(playId("a")).events).toEqual([]); expect(room.reportFailed(playId("a"), "x").events).toEqual([]); expect(room.toSnapshot()).toEqual(before); });
test("tells everyone when it pauses after failures", () => { ["a", "b", "c"].forEach(addOnly); start("1"); room.reportFailed(playId("1"), "x"); start("2"); room.reportFailed(playId("2"), "x"); start("3"); expect(types(room.reportFailed(playId("3"), "x"))).toEqual(["song-failed", "paused-after-failures"]); });
test("starts nothing while the player is away", () => { addOnly("a"); room.playerLost(T0); expect(room.startNext(playId("1"), T0)).toBeNull(); room.playerReturned(T0); expect(room.startNext(playId("1"), T0)).not.toBeNull(); });
test("wants an auto pick only when nothing waits and it has a seed", () => { expect(room.wantsAutoPick).toBe(false); play("a"); expect(room.wantsAutoPick).toBe(true); addOnly("b"); expect(room.wantsAutoPick).toBe(false); });
test("discards a pick that arrives after a person added a song", () => { play("a"); addOnly("b"); expect(room.offerAutoPick(entryId("x"), [found("x")])).toEqual({ ok: false, reason: "not-needed" }); });
test("switching auto queue off drops its waiting pick", () => { play("a"); room.offerAutoPick(entryId("x"), [found("x")]); room.switchAutoQueue(false, owner.id, T0); expect(room.playback.queue.entries).toEqual([]); expect(room.wantsAutoPick).toBe(false); });
test("does not offer a removed auto pick again", () => { play("a"); room.offerAutoPick(entryId("x"), [found("x")]); room.removeSong(entryId("x"), owner.id, T0); expect(room.offerAutoPick(entryId("y"), [found("x")])).toEqual({ ok: false, reason: "nothing-suitable" }); });
test.each([-1, 101, 50.5])("refuses volume %d", (n) => expect(room.setVolume(n, T0)).toEqual({ ok: false, reason: "out-of-range" }));
test("a refused action changes no songs", () => { play("a"); const before = room.playback.toSnapshot(); room.moveSong(entryId("a"), 0, owner.id, T0); expect(room.playback.toSnapshot()).toEqual(before); });
test("survives being saved and restored mid-song", () => { play("a"); addOnly("b"); room.openVote(ana.id, T0); expect(Room.restore(roundTrip(room.toSnapshot())).toSnapshot()).toEqual(room.toSnapshot()); });
```

- [ ] **Step 2: Write the failing voting tests**

```ts
test("skips at once when more than half of guests agree", () => { play("a"); room.openVote(ana.id, T0); const r = room.castVote(ben.id, "skip", T0); expect(types(r)).toEqual(["vote-closed", "song-skipped"]); expect(room.playback.current).toBeNull(); });
test("a vote about an ended song never touches the next one", () => { play("a"); addOnly("b"); room.openVote(ana.id, T0); room.reportEnded(playId("a")); start("b"); expect(room.castVote(ben.id, "skip", T0)).toEqual({ ok: false, reason: "no-vote" }); room.tick(T0 + MINUTE - 1); expect(room.playback.current?.id).toBe("b"); });
test("a song that is still starting can be voted on", () => { addOnly("a"); start("a"); expect(room.openVote(ana.id, T0).ok).toBe(true); });
test("a guest arriving mid-vote is counted; the owner is not", () => { play("a"); room.openVote(ana.id, T0); room.arrive(cat, T0); room.arrive(owner, T0); expect(room.voting.current?.toSnapshot().guests).toHaveLength(3); });
test("reports totals without saying who voted which way", () => { play("a"); room.openVote(ana.id, T0); const { events } = room.tick(T0 + 30 * SECOND); expect(events).toEqual([{ type: "vote-closed", result: "keep", totals: { skip: 1, keep: 0 } }]); });
```

- [ ] **Step 3: Write the failing time tests**

```ts
test("fails a song that does not start within 60 seconds", () => { addOnly("a"); start("a"); expect(room.nextWakeAt).toBe(T0 + 60 * SECOND); expect(types(room.tick(T0 + 60 * SECOND))).toEqual(["song-failed"]); });
test("losing the player while starting is not a failure", () => { addOnly("a"); start("a"); room.playerLost(T0 + SECOND); expect(room.tick(T0 + HOUR).events).toEqual([]); room.playerReturned(T0 + HOUR); expect(room.nextWakeAt).toBe(T0 + HOUR + 60 * SECOND); });
test("wakes for a running vote", () => { play("a"); room.openVote(ana.id, T0); expect(room.nextWakeAt).toBe(T0 + 30 * SECOND); });
test("rests auto queue after 3 quiet hours and wakes on activity", () => { play("a"); expect(types(room.tick(T0 + 3 * HOUR))).toEqual(["auto-queue-rested"]); expect(room.wantsAutoPick).toBe(false); expect(types(room.arrive(ana, T0 + 4 * HOUR))).toEqual(["auto-queue-woke"]); expect(room.wantsAutoPick).toBe(true); });
test("music and player reports are not human activity", () => { play("a"); room.reportPosition(playId("a"), 10, T0 + HOUR); room.reportEnded(playId("a")); expect(room.toSnapshot().lastActivityAt).toBe(T0); });
test("ends after 12 quiet hours, even with the player connected", () => { expect(room.tick(T0 + 12 * HOUR - 1).ended).toBeNull(); expect(room.tick(T0 + 12 * HOUR).ended).toBe("inactive"); });
test("ends 4 hours after losing the player", () => { room.playerLost(T0 + HOUR); expect(room.tick(T0 + 5 * HOUR - 1).ended).toBeNull(); expect(room.tick(T0 + 5 * HOUR).ended).toBe("player-away"); });
test("ticking twice does no harm", () => { addOnly("a"); addOnly("b"); start("a"); room.tick(T0 + 60 * SECOND); const before = room.toSnapshot(); expect(room.tick(T0 + 60 * SECOND).events).toEqual([]); expect(room.toSnapshot()).toEqual(before); });
```

- [ ] **Step 4: Run** `pnpm test room`. Expected: FAIL.
- [ ] **Step 5: Implement.** If `room.ts` nears 300 lines, move the four `tick` rules into `room-schedule.ts`; do not split the class.
- [ ] **Step 6: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: add room rules`

---

### Task 10: Registry

**Files:** Create `attempt-limit.ts`, `pairings.ts`, `open-rooms.ts`, `registry.ts`. Test: `attempt-limit.test.ts`, `pairings.test.ts`, `open-rooms.test.ts`, `registry.test.ts`.

**Interfaces:**
- Produces:

```ts
type AttemptLimitSnapshot = { readonly failures: readonly (readonly [PersonId, readonly EpochMs[]])[] };
class AttemptLimit { // the maximum is passed in, so one class serves both kinds of code
  static empty(max: number): AttemptLimit; static restore(max: number, s: AttemptLimitSnapshot): AttemptLimit; toSnapshot(): AttemptLimitSnapshot;
  isBlocked(id: PersonId, now: EpochMs): boolean;
  recordFailure(id: PersonId, now: EpochMs): void; // forgets everyone's failures older than the window
}

type PairingsSnapshot = { readonly waiting: readonly { readonly code: Code; readonly playerId: PlayerId; readonly expiresAt: EpochMs }[];
  readonly paired: readonly (readonly [PersonId, PlayerId])[]; readonly attempts: AttemptLimitSnapshot };
class Pairings {
  static empty(): Pairings; static restore(s: PairingsSnapshot): Pairings; toSnapshot(): PairingsSnapshot;
  offerCode(playerId: PlayerId, code: Code, now: EpochMs): Outcome<"already-paired" | "code-taken", { readonly expiresAt: EpochMs }>; // replaces the player's earlier code
  claim(claim: { code: Code; by: PersonId; replace: boolean; now: EpochMs }): Outcome<"too-many-attempts" | "wrong-code" | "has-player", { readonly playerId: PlayerId; readonly replaced: PlayerId | null }>;
  unpair(ownerId: PersonId): PlayerId | null;
  playerOf(ownerId: PersonId): PlayerId | null; ownerOf(playerId: PlayerId): PersonId | null;
}

type OpenRoom = { readonly id: RoomId; readonly code: Code; readonly ownerId: PersonId };
type OpenRoomsSnapshot = { readonly rooms: readonly OpenRoom[]; readonly attempts: AttemptLimitSnapshot };
class OpenRooms {
  static empty(): OpenRooms; static restore(s: OpenRoomsSnapshot): OpenRooms; toSnapshot(): OpenRoomsSnapshot;
  open(room: OpenRoom): Outcome<"service-full" | "code-taken", { readonly room: OpenRoom; readonly isNew: boolean }>;
  close(id: RoomId): void;
  ofOwner(ownerId: PersonId): OpenRoom | null;
  find(code: Code, by: PersonId, now: EpochMs): Outcome<"too-many-attempts" | "no-such-room", { readonly room: OpenRoom }>;
}

type RegistrySnapshot = { readonly pairings: PairingsSnapshot; readonly openRooms: OpenRoomsSnapshot };
class Registry {
  static empty(): Registry; static restore(s: RegistrySnapshot): Registry; toSnapshot(): RegistrySnapshot;
  offerPairingCode(playerId: PlayerId, code: Code, now: EpochMs): ReturnType<Pairings["offerCode"]>;
  pair(claim: { code: Code; by: PersonId; replace: boolean; now: EpochMs }): Outcome<"too-many-attempts" | "wrong-code" | "has-player", { readonly playerId: PlayerId; readonly replaced: PlayerId | null; readonly endedRoom: OpenRoom | null }>;
  unpair(ownerId: PersonId): { readonly unpaired: PlayerId | null; readonly endedRoom: OpenRoom | null };
  startRoom(room: OpenRoom, isPlayerOnline: boolean): Outcome<"no-player" | "player-offline" | "service-full" | "code-taken", { readonly room: OpenRoom; readonly isNew: boolean }>;
  closeRoom(id: RoomId): void; // room ended, or starting it failed; safe to repeat
  findRoom(code: Code, by: PersonId, now: EpochMs): ReturnType<OpenRooms["find"]>;
  whereToGo(playerId: PlayerId): "unpaired" | "wait" | OpenRoom;
}
```

- [ ] **Step 1: Write the failing tests**

```ts
// attempt-limit.test.ts
test("blocks one person after too many failures, for 10 minutes", () => { for (let i = 0; i < 5; i++) limit.recordFailure(ana, T0); expect(limit.isBlocked(ana, T0)).toBe(true); expect(limit.isBlocked(ben, T0)).toBe(false); expect(limit.isBlocked(ana, T0 + 10 * MINUTE)).toBe(false); });
test("forgets old failures", () => { limit.recordFailure(ana, T0); limit.recordFailure(ben, T0 + HOUR); expect(limit.toSnapshot().failures).toHaveLength(1); });

// pairings.test.ts
test("a code works once", () => { p.offerCode(player1, code, T0); expect(claim(ana)).toMatchObject({ ok: true, playerId: player1, replaced: null }); expect(claim(ben)).toEqual({ ok: false, reason: "wrong-code" }); });
test("a code expires after 10 minutes", () => { p.offerCode(player1, code, T0); expect(claim(ana, { now: T0 + 10 * MINUTE })).toEqual({ ok: false, reason: "wrong-code" }); });
test("a new code replaces the player's earlier one", () => { p.offerCode(player1, code, T0); p.offerCode(player1, code2, T0); expect(claim(ana)).toEqual({ ok: false, reason: "wrong-code" }); });
test("replacing a player needs confirmation and does not use up the code", () => { pairUp(ana, player1); p.offerCode(player2, code, T0); expect(claim(ana)).toEqual({ ok: false, reason: "has-player" }); expect(claim(ana, { replace: true })).toMatchObject({ ok: true, playerId: player2, replaced: player1 }); expect(p.ownerOf(player1)).toBeNull(); });
test("stops guessing even when a later guess is right", () => { for (let i = 0; i < 5; i++) claim(ana, { code: wrong }); p.offerCode(player1, code, T0); expect(claim(ana)).toEqual({ ok: false, reason: "too-many-attempts" }); });

// open-rooms.test.ts
test("opens at most 20 rooms, and one more when a place is free", () => { for (let i = 0; i < 20; i++) expect(rooms.open(roomNo(i)).ok).toBe(true); expect(rooms.open(roomNo(20))).toEqual({ ok: false, reason: "service-full" }); rooms.close(roomNo(3).id); expect(rooms.open(roomNo(20)).ok).toBe(true); });
test("leads an owner back to their open room, even when full", () => { for (let i = 0; i < 20; i++) rooms.open(roomNo(i)); expect(rooms.open({ ...roomNo(99), ownerId: roomNo(0).ownerId })).toEqual({ ok: true, room: roomNo(0), isNew: false }); });
test("refuses a code that is in use", () => { rooms.open(roomNo(0)); expect(rooms.open({ ...roomNo(1), code: roomNo(0).code })).toEqual({ ok: false, reason: "code-taken" }); });
test("a wrong code and an ended room look the same", () => { rooms.open(roomNo(0)); rooms.close(roomNo(0).id); const gone = rooms.find(roomNo(0).code, ana, T0); expect(gone).toEqual({ ok: false, reason: "no-such-room" }); expect(rooms.find(roomNo(1).code, ana, T0)).toEqual(gone); });
test("stops guessing room codes after 10 wrong ones", () => { rooms.open(roomNo(0)); for (let i = 1; i <= 10; i++) rooms.find(roomNo(i).code, ana, T0); expect(rooms.find(roomNo(0).code, ana, T0)).toEqual({ ok: false, reason: "too-many-attempts" }); });

// registry.test.ts
test("needs a paired player that is online", () => { expect(reg.startRoom(room1, true)).toEqual({ ok: false, reason: "no-player" }); pairUp(ana, player1); expect(reg.startRoom(room1, false)).toEqual({ ok: false, reason: "player-offline" }); expect(reg.whereToGo(player1)).toBe("wait"); expect(reg.startRoom(room1, true).ok).toBe(true); expect(reg.whereToGo(player1)).toEqual(room1); });
test("replacing or unpairing a player ends the owner's room", () => { pairUp(ana, player1); reg.startRoom(room1, true); reg.offerPairingCode(player2, code, T0); expect(reg.pair({ code, by: ana, replace: true, now: T0 })).toMatchObject({ endedRoom: room1 }); expect(reg.whereToGo(player1)).toBe("unpaired"); expect(reg.whereToGo(player2)).toBe("wait"); reg.startRoom(room1, true); expect(reg.unpair(ana)).toEqual({ unpaired: player2, endedRoom: room1 }); });
test("closing a room keeps the pairing and frees the code", () => { pairUp(ana, player1); reg.startRoom(room1, true); reg.closeRoom(room1.id); reg.closeRoom(room1.id); expect(reg.whereToGo(player1)).toBe("wait"); expect(reg.startRoom(room1, true)).toMatchObject({ ok: true, isNew: true }); });
test("survives being saved and restored", () => { pairUp(ana, player1); reg.startRoom(room1, true); expect(Registry.restore(roundTrip(reg.toSnapshot())).toSnapshot()).toEqual(reg.toSnapshot()); });
```

- [ ] **Step 2: Run** `pnpm test`. Expected: the four new files FAIL.
- [ ] **Step 3: Implement.** `offerCode` and `claim` drop expired codes first. `startRoom` returns an owner's existing room before checking that the player is online.
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add registry rules`

---

### Task 11: One whole evening

Proves the pieces work together, and that a room can be unloaded at any moment.

**Files:**
- Modify: `packages/core/src/index.ts`, `README.md`
- Test: `packages/core/test/domain/evening.test.ts`

- [ ] **Step 1: Write the test.** `step(action)` replaces `room` with `Room.restore(roundTrip(room.toSnapshot()))`, runs the action, and adds its events to `log`.

```ts
test("an evening plays through, with the room unloaded before every step", () => {
  // Owner, Ana, Ben and Cat arrive. Ana adds "a1" and "a2", then Ben adds "b1".
  // a1 plays and ends. During a2, Ana opens a vote; Ben votes skip, which passes it at once.
  // b1 plays; an auto pick "x" is offered and waits; b1 ends; x starts.
  // The player is lost for a minute and returns; x ends. Nobody returns for 12 hours.
  expect(startedTitles(log)).toEqual(["a1", "a2", "b1", "x"]);
  expect(log.filter((e) => e.type === "song-skipped")).toMatchObject([{ by: "vote", entry: { song: { title: "a2" } } }]);
  expect(log.filter((e) => e.type === "joined")).toHaveLength(4);
  expect(ended).toBe("inactive");
});
```

- [ ] **Step 2: Run** `pnpm test evening`. Expected: PASS. If it fails, the fault is in an entity: add the missing test to that entity's file, then fix it there.
- [ ] **Step 3: Export** every public type, class and function of the domain from `index.ts`, by name. Set the README status to "Domain core built and tested. Nothing to run yet."
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `test: play one whole evening through the domain`, push, and open a pull request into `dev` with the `pnpm check` output and the Task 2 rule proofs.

---

## Not in this plan

Each needs its own plan, in this order: use cases and ports; cloud, player and plain page, including the usage measurement; page design, big screen, installer and updates. These design rules wait for them: the 15-second search limit, search rate, link parsing, Google sign-in, credentials, storing the log, and the player's `yt-dlp` updates.
