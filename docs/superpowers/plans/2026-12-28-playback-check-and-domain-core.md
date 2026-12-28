# Playback Check and Domain Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove that a room's music can be found and played on headless Linux, then build and test the complete domain core.

**Architecture:** Covers build steps 1 and 2 of the design. The domain is a TypeScript package with no dependencies: classes for state that changes under rules, plain types for values, functions for stateless decisions. `Room` and `Registry` are the two outer classes; everything else lives inside one of them. Use cases, Cloudflare, the player and pages come in later plans.

**Tech Stack:** Node 24, pnpm 11, TypeScript 7.1.2, Vitest 5.1.2, Biome 2.6.12, dependency-cruiser 18.9.1.

**Spec:** `docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md`

## Global Constraints

- Read `AGENTS.md` and the documents it points to. Use glossary words for every name.
- `packages/core` has no runtime dependencies and never touches the clock, randomness, network or storage. Time, IDs and random bytes arrive as arguments.
- Expected refusals are returned as `{ ok: false, reason }`. A refusal leaves the object unchanged. What a refusal should leave behind, such as a counted wrong code, is recorded by a separate call.
- Every class has private state, `toSnapshot()` returning plain JSON data, and `static restore(snapshot)`. Its tests include a round trip through `JSON.stringify`.
- 50 lines per function, 300 per file. Split by purpose, never to pass the limit.
- Tests come first, one entity at a time, named as the rule they prove. Import from the entity's own file.
- `EpochMs` is a `number` of milliseconds. Songs are measured in seconds.
- Every task ends with one commit, and from Task 2 on with `pnpm check` passing. Commits end with the attribution line the session requires. Work on branch `feature/domain-core`, created from `dev` once `docs/project-rules` is merged.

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

Values the design leaves open, chosen here: `SEED_POOL` 5 songs; `ROOM_CODE_LENGTH` 6; `PAIRING_CODE_LENGTH` 8; `MAX_WRONG_PAIRING_CODES` 5 and `MAX_WRONG_ROOM_CODES` 10 per attempt key in `ATTEMPT_WINDOW_MS` 10 minutes; `DEFAULT_VOLUME` 100.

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
| AttemptLimit | class | Counting recent wrong codes, without knowing whose they are | `attempt-limit.ts` |
| Registry | class | Owns pairings, open rooms and wrong-code limits, and keeps them consistent | `registry.ts` |

The activity log is not a class. `Room` returns typed events, and a later plan stores the latest 500 separately, so a live room never carries its log. All paths are under `packages/core/src/domain/`; tests are under `packages/core/test/domain/` with the same name and `.test.ts`.

---

### Task 1: Playback check by hand

> **Outcome, 2026-12-28.** The steps below were run and led the Product Owner to switch playback from `mpv` to YouTube's embedded player. Results are in `docs/checks/2026-12-28-playback.md`. The domain tasks are unchanged: they do not know how a song is played. The steps stay here as the record of what was tried.

No app code. Needs a Linux machine with sound, and a person listening. This task can stop the whole plan.

**Files:**
- Create: `docs/checks/2026-12-28-playback.md`

- [ ] **Step 1: Install the tools.** The person runs `sudo apt install mpv`. Then, in an empty folder outside the repository:

```bash
curl -fLO https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/yt-dlp_linux
curl -fLO https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip
unzip deno-x86_64-unknown-linux-gnu.zip && chmod +x yt-dlp_linux && export PATH="$PWD:$PATH"
```

On an arm64 machine, download `yt-dlp_linux_aarch64` and `deno-aarch64-unknown-linux-gnu.zip` instead and use those names below.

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

Expected: 10 seconds of clear sound each time. Elapsed time minus 10 is only an estimate of the silence: it includes starting and closing `mpv`.

Then run the command for two songs in a row, joined with `;`, and time with a stopwatch from the last sound of the first to the first sound of the second. Do this three times. This is the measured silence.

- [ ] **Step 5: Record** the date, tool versions, processor, commands, results, the estimates and the three measured silences in `docs/checks/2026-12-28-playback.md`.

- [ ] **Step 6: Decide.** If search, mix or sound fails, stop and report to the Product Owner. If the measured silence is usually over 5 seconds, ask whether loading the next song early should enter the design. Otherwise commit: `docs: record playback check`.

---

### Task 2: Project setup

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.gitignore`, `.nvmrc`, `tsconfig.base.json`, `biome.json`, `.dependency-cruiser.cjs`, `packages/core/{package.json,tsconfig.json,tsconfig.test.json}`, `packages/core/src/domain/limits.ts`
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

`packages/core/package.json`: name `@lmq/core`, private, version `0.0.0`, `"type": "module"`. It gets an `index.ts` and `exports` when the first app needs something from it. Its `tsconfig.json` extends the base with `"lib": ["ES2023"], "types": []` and includes `src`. `tsconfig.test.json` is the same with `"types": ["node"]` and includes `src` and `test`.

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
- [ ] **Step 5: Create `limits.ts`** with every constant from Global Constraints.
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

The plan that creates the first app must add `apps` to `check:layers` and `check:types`, and prove the app and page component rules the same way, importing both by relative path and by package name (`@lmq/core`).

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
type AttemptKey; // stands for one person when counting wrong codes; made by the caller, never an account ID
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
test("checks the limit before the duplicate", () => { for (const n of ["1", "2", "3", "4", "5"]) add(q, n, ana); expect(q.add({ id: entryId("again"), song: aSong("1"), addedBy: ana })).toEqual({ ok: false, reason: "limit-reached" }); });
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
type PlaySnapshot = { readonly id: PlayId; readonly entry: QueueEntry;
  readonly startDeadline: EpochMs | null; // null once playing; until then the play is "starting"
  readonly isPaused: boolean; readonly positionSeconds: number; readonly measuredAt: EpochMs };
class Play {
  static request(id: PlayId, entry: QueueEntry, now: EpochMs): Play;
  static restore(snapshot: PlaySnapshot): Play;
  toSnapshot(): PlaySnapshot;
  get id(): PlayId; get entry(): QueueEntry; get isPaused(): boolean;
  get startDeadline(): EpochMs | null;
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
test("pausing while starting keeps the deadline, also after a restore", () => { const p = request(T0); p.pause(T0 + 10 * SECOND); expect(Play.restore(roundTrip(p.toSnapshot())).startDeadline).toBe(T0 + 60 * SECOND); });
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
  recordStarted(entry: QueueEntry): void; // last 50 are avoided; a person's song becomes a seed, unless rejected
  recordRejected(id: VideoId): void;     // skipped, failed, or removed as an auto pick; also stops being a seed
  avoids(id: VideoId): boolean;
  get hasSeed(): boolean;
  takeSeed(): VideoId | null;            // rotates through the latest 5
}
function chooseAutoPick(candidates: readonly FoundVideo[], history: PlayHistory, current: VideoId | null): Song | null; // first suitable, never the current song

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
test("avoids the last 50 songs played, then forgets the oldest", () => { for (let i = 0; i < 51; i++) h.recordStarted(entry(`s${i}`, ana)); expect(h.avoids(aSong("s0").videoId)).toBe(false); expect(h.avoids(aSong("s1").videoId)).toBe(true); });
test("never picks a skipped song again, however long ago", () => { h.recordRejected(aSong("a").videoId); for (let i = 0; i < 60; i++) h.recordStarted(entry(`s${i}`, ana)); expect(h.avoids(aSong("a").videoId)).toBe(true); });
test("rotates seeds among people's songs", () => { h.recordStarted(entry("a", ana)); h.recordStarted(entry("b", ben)); expect([h.takeSeed(), h.takeSeed(), h.takeSeed()]).toEqual([aSong("a").videoId, aSong("b").videoId, aSong("a").videoId]); });
test("keeps the latest 5 seeds, and its place among them after a restore", () => { for (const n of ["a", "b", "c", "d", "e", "f"]) h.recordStarted(entry(n, ana)); expect(h.takeSeed()).toBe(aSong("b").videoId); h = PlayHistory.restore(roundTrip(h.toSnapshot())); expect(h.takeSeed()).toBe(aSong("c").videoId); });
test("auto picks and skipped songs are not seeds", () => { h.recordStarted(entry("x", "auto")); h.recordStarted(entry("a", ana)); h.recordRejected(aSong("a").videoId); expect(h.hasSeed).toBe(false); expect(h.takeSeed()).toBeNull(); });
test("picks the first suitable song", () => {
  h.recordStarted(entry("played", ana));
  const found = (name: string, changes = {}) => ({ ...aSong(name), isLive: false, ...changes });
  expect(chooseAutoPick([found("played"), found("now"), found("live", { isLive: true }), found("long", { durationSeconds: 601 }), found("unknown", { durationSeconds: null }), found("ok", { durationSeconds: 600 })], h, aSong("now").videoId)?.title).toBe("ok");
  expect(chooseAutoPick([found("played")], h, null)).toBeNull();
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
test("a skipped or failed song is not picked again", () => { add("a"); add("b"); play("1"); pb.finish(playId("1"), "skipped"); fail("2"); expect(pb.history.avoids(aSong("a").videoId)).toBe(true); expect(pb.history.avoids(aSong("b").videoId)).toBe(true); expect(pb.history.hasSeed).toBe(false); });
test("a song that never started does not push a played one out of the last 50", () => { for (let i = 0; i < 50; i++) { add(`s${i}`); play(`${i}`); pb.finish(playId(`${i}`), "ended"); } add("bad"); fail("bad"); expect(pb.history.avoids(aSong("s0").videoId)).toBe(true); });
test("refuses to pause or resume twice, changing nothing", () => { add("a"); play("1"); pb.pause(T0); const paused = pb.toSnapshot(); expect(pb.pause(T0 + SECOND)).toEqual({ ok: false, reason: "already-paused" }); expect(pb.toSnapshot()).toEqual(paused); pb.resume(T0 + MINUTE); const resumed = pb.toSnapshot(); expect(pb.resume(T0 + HOUR)).toEqual({ ok: false, reason: "not-paused" }); expect(pb.toSnapshot()).toEqual(resumed); });
test("survives being saved and restored mid-song", () => { add("a"); add("b"); play("1"); expect(Playback.restore(roundTrip(pb.toSnapshot())).toSnapshot()).toEqual(pb.toSnapshot()); });
```

`add(name)` adds a song by Ana. `play(id)` starts the next song and confirms it. `fail(id)` starts the next song and finishes it as failed.

- [ ] **Step 2: Run** `pnpm test play`. Expected: FAIL.
- [ ] **Step 3: Implement.** `confirmStarted` calls `recordStarted`; finishing as `skipped` or `failed` calls `recordRejected`. The design skips a failed song automatically and never picks a skipped one; without this, one unplayable pick would be chosen again until the room pauses itself. Pause and resume also pause and resume the current play.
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
  countGuest(id: PersonId, now: EpochMs): void; // a guest arrived; no effect once the vote is closed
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
test("guests arriving during the vote raise the count, once each", () => { const v = voteOf(5, 2, 0); v.countGuest(guest(8), T0); v.countGuest(guest(8), T0); expect(v.toSnapshot().guests).toHaveLength(6); v.cast(guest(2), "skip", T0); expect(v.result(T0)).toBe("open"); v.cast(guest(3), "skip", T0); expect(v.result(T0)).toBe("skip"); });
test("a voter not yet counted raises the count once", () => { const v = voteOf(5, 1, 0); v.cast(guest(9), "skip", T0); v.cast(guest(9), "keep", T0); expect(v.toSnapshot().guests).toHaveLength(6); expect(v.totals).toEqual({ skip: 1, keep: 1 }); });
test("a decided vote never reopens", () => { const v = voteOf(5, 3, 0); v.countGuest(guest(8), T0); expect(v.cast(guest(0), "keep", T0)).toEqual({ ok: false, reason: "vote-closed" }); expect(v.result(T0)).toBe("skip"); expect(v.totals).toEqual({ skip: 3, keep: 0 }); });
test("a guest arriving after time ran out does not change the result", () => { const v = voteOf(10, 2, 0); v.countGuest(guest(11), T0 + 30 * SECOND); expect(v.result(T0 + 30 * SECOND)).toBe("skip"); });
test("a vote survives being saved and restored", () => { const v = voteOf(5, 2, 1); expect(SkipVote.restore(roundTrip(v.toSnapshot())).toSnapshot()).toEqual(v.toSnapshot()); });
test("takes no votes after time runs out", () => expect(voteOf(5, 1, 0).cast(guest(1), "skip", T0 + 30 * SECOND)).toEqual({ ok: false, reason: "vote-closed" }));

test("runs one vote at a time", () => { open(ana, T0); expect(open(ben, T0)).toEqual({ ok: false, reason: "vote-running" }); });
test("needs at least 2 guests", () => expect(v.open({ playId: play1, openedBy: ana, guests: [ana], now: T0 })).toEqual({ ok: false, reason: "too-few-guests" }));
test("a play that was kept cannot be voted on again", () => { open(ana, T0); expect(v.settle(T0 + 30 * SECOND)?.result).toBe("keep"); expect(open(ben, T0 + MINUTE)).toEqual({ ok: false, reason: "already-kept" }); expect(open(ben, T0 + MINUTE, play2).ok).toBe(true); });
test("a guest opens at most one vote every 5 minutes, even if it was cancelled", () => { open(ana, T0); v.cancel(); expect(open(ana, T0 + 5 * MINUTE - 1, play2)).toEqual({ ok: false, reason: "opened-recently" }); expect(open(ana, T0 + 5 * MINUTE, play2).ok).toBe(true); });
test("settles nothing while a vote is open or none exists", () => { expect(v.settle(T0)).toBeNull(); open(ana, T0); expect(v.settle(T0)).toBeNull(); });
test("survives being saved and restored", () => { open(ana, T0); expect(Voting.restore(roundTrip(v.toSnapshot())).toSnapshot()).toEqual(v.toSnapshot()); });
```

- [ ] **Step 2: Run** `pnpm test vot`. Expected: FAIL.
- [ ] **Step 3: Implement.** `skipsNeeded` is the larger of 2 and one fifth of guests rounded up. The guest list is a set: opening and casting add the voter to it. A vote is closed when its time is up or more than half have voted skip; nothing changes it after that. `openedAt` keeps only the last 5 minutes. Refusal order in `open` is the order listed in its type.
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

**One order for every event**, whether a message or an alarm: load the room, `tick`, then `noteActivity` if a person did something on the page, then the action, then save once if anything changed. If `tick` ends the room, stop there. So nothing acts on an overdue vote or song, and a search or a refused action still counts as activity. The use case plan puts this order in one place.

**One small record.** `RoomSnapshot` is a room's live state, loaded and saved together. The activity log is never in it. It grows with people, waiting songs and a few remembered IDs, not with every event, so it stays small enough to load for any event, however long the party has lasted.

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
  readonly autoQueue: { readonly isEnabled: boolean; readonly isResting: boolean; readonly askedPick: EntryId | null };
  readonly lastActivityAt: EpochMs; readonly playerLostAt: EpochMs | null };

class Room {
  static open(room: { id: RoomId; code: Code; ownerId: PersonId; now: EpochMs }): Room;
  static restore(s: RoomSnapshot): Room; toSnapshot(): RoomSnapshot;
  roleOf(id: PersonId): Role | null; findWaiting(id: EntryId): QueueEntry | null; // for permission checks

  // Time. The caller sets one alarm for nextWakeAt.
  get nextWakeAt(): EpochMs;
  tick(now: EpochMs): Events & { readonly ended: Exclude<EndReason, "owner-ended"> | null };
  noteActivity(now: EpochMs): Events; // a person opened or returned to the page, or did anything on it

  // People
  arrive(profile: Profile, now: EpochMs): Events; // a page connected, perhaps by itself
  leave(id: PersonId, now: EpochMs): void;
  addSong(add: { entryId: EntryId; song: Song; by: PersonId }): Outcome<"limit-reached" | "already-waiting", Events>;
  removeSong(id: EntryId, by: PersonId): Outcome<"not-waiting", Events>;
  moveSong(id: EntryId, toIndex: number, by: PersonId): Outcome<"not-waiting" | "auto-pick", Events>;
  skip(by: PersonId): Outcome<"nothing-playing", Events>;
  pause(by: PersonId, now: EpochMs): Outcome<"already-paused", Events>;
  resume(by: PersonId, now: EpochMs): Outcome<"not-paused", Events>;
  setVolume(percent: number): Outcome<"out-of-range">; // whole numbers 0 to 100
  switchAutoQueue(isEnabled: boolean, by: PersonId): Events;
  openVote(by: PersonId, now: EpochMs): Outcome<"nothing-playing" | "vote-running" | "already-kept" | "too-few-guests" | "opened-recently", Events>;
  castVote(by: PersonId, choice: Choice, now: EpochMs): Outcome<"no-vote" | "vote-closed", Events>;

  // Player
  startNext(id: PlayId, now: EpochMs): PlaySnapshot | null; // also null while the player is away
  reportStarted(id: PlayId, now: EpochMs): Events;  // reports about an earlier play return no events
  reportEnded(id: PlayId): Events;
  reportFailed(id: PlayId, why: string): Events;
  reportPosition(id: PlayId, seconds: number, now: EpochMs): void;
  playerLost(now: EpochMs): Events; playerReturned(now: EpochMs): Events;

  // Auto pick
  get wantsAutoPick(): boolean;
  askAutoPick(id: EntryId): VideoId | null; // the seed to look up; null if no pick is wanted
  offerAutoPick(id: EntryId, candidates: readonly FoundVideo[]): Outcome<"not-needed" | "nothing-suitable", Events>;
}
```

Rules this class adds:
- `wantsAutoPick` is true when auto queue is on and awake, the player is present, the room is not paused after failures, nothing waits, a seed exists, and no pick is already asked for.
- `askAutoPick` remembers the ID it was given. Only an offer with that ID is taken; any other is `not-needed`. So is every offer while auto queue is off or resting. Taking a pick, or a person adding a song, forgets it. A lookup that fails, or finds nothing suitable, therefore needs no call: the ID stays, no other pick is wanted, and the room is quiet until someone adds a song. A pick refused because auto queue is off or resting ends the same way, even after auto queue is back (RP4).
- Everything outside the room reads it through `toSnapshot()`, `roleOf` and `findWaiting`. It never hands out the objects inside it.
- When a play finishes in any way, its vote is cancelled.
- When switched on, auto queue rests after 3 hours without human activity and drops its waiting pick. `noteActivity` wakes it. Switching it off also drops the pick. Switching it to what it already is returns no events.
- An auto pick the owner removes is recorded as rejected. Otherwise the next lookup would offer the same song again at once, and removing it would do nothing.
- While the player is away, the 60-second start deadline does not apply. Its return calls `renewRequest`.
- `tick` applies everything due, earliest deadline first, however late it is called: room end, vote result, start timeout (fails with `why: "no answer from the player"`), auto queue rest. That is also the order for equal deadlines. It stops when the room ends. Calling it early or twice does no harm.
- `room-schedule.ts` holds what falls due and when: the function that finds the earliest due item. `nextWakeAt` and `tick` both use it.

- [ ] **Step 1: Write the failing song tests.** `room` is opened at `T0` with the owner, Ana and Ben present. `types(result)` lists event types. `addOnly("a")` adds a song by Ana. `start("1")` calls `startNext` with play ID `"1"`. `play("a")` does both with ID `"a"` and confirms it. `ask("x")` calls `askAutoPick`; `pick("x", ...names)` asks, then calls `offer`, which offers those songs, or `"x"` itself. `current()` and `waiting()` read the current play and queue entries from the snapshot. `reload()` replaces `room` with a restored round trip.

```ts
test("logs a person joining only the first time", () => { expect(types(room.arrive(cat, T0))).toEqual(["joined"]); room.leave(cat.id, T0); expect(types(room.arrive(cat, T0))).toEqual([]); });
test("says who skipped a song", () => { play("a"); const r = room.skip(owner.id); expect(r.ok && r.events).toMatchObject([{ type: "song-skipped", by: owner.id }]); expect(current()).toBeNull(); });
test("has nothing to skip or vote on before a song starts", () => { addOnly("a"); expect(room.skip(owner.id)).toEqual({ ok: false, reason: "nothing-playing" }); expect(room.openVote(ana.id, T0)).toEqual({ ok: false, reason: "nothing-playing" }); });
test("a late report about an earlier play changes nothing", () => { play("a"); room.reportEnded(playId("a")); play("b"); const before = room.toSnapshot(); expect(room.reportEnded(playId("a")).events).toEqual([]); expect(room.reportFailed(playId("a"), "x").events).toEqual([]); expect(room.toSnapshot()).toEqual(before); });
test("tells everyone when it pauses after failures", () => { ["a", "b", "c"].forEach(addOnly); start("1"); room.reportFailed(playId("1"), "x"); start("2"); room.reportFailed(playId("2"), "x"); start("3"); expect(types(room.reportFailed(playId("3"), "x"))).toEqual(["song-failed", "paused-after-failures"]); addOnly("d"); expect(room.startNext(playId("4"), T0)).toBeNull(); room.resume(owner.id, T0); expect(room.startNext(playId("4"), T0)?.entry.id).toBe("d"); });
test("starts nothing while the player is away", () => { addOnly("a"); room.playerLost(T0); expect(room.startNext(playId("1"), T0)).toBeNull(); room.playerReturned(T0); expect(room.startNext(playId("1"), T0)).not.toBeNull(); });
test("wants an auto pick only when nothing waits and it has a seed", () => { expect(room.wantsAutoPick).toBe(false); play("a"); expect(room.wantsAutoPick).toBe(true); addOnly("b"); expect(room.wantsAutoPick).toBe(false); });
test("discards a pick asked for before a person added a song, even once that song plays", () => { play("a"); ask("x"); addOnly("b"); expect(offer("x")).toEqual({ ok: false, reason: "not-needed" }); reload(); room.reportEnded(playId("a")); start("b"); expect(room.wantsAutoPick).toBe(true); expect(offer("x")).toEqual({ ok: false, reason: "not-needed" }); ask("y"); expect(offer("x").ok).toBe(false); expect(offer("y").ok).toBe(true); });
test("asks for one pick at a time", () => { play("a"); expect(ask("x")).toBe(aSong("a").videoId); expect(room.wantsAutoPick).toBe(false); expect(ask("y")).toBeNull(); });
test("after a failed pick stays quiet until someone adds a song", () => { play("a"); expect(pick("x", "a")).toEqual({ ok: false, reason: "nothing-suitable" }); reload(); room.noteActivity(T0); room.switchAutoQueue(false, owner.id); room.switchAutoQueue(true, owner.id); room.reportEnded(playId("a")); expect(room.wantsAutoPick).toBe(false); play("b"); expect(room.wantsAutoPick).toBe(true); });
test.each([
  ["is switched off", () => room.switchAutoQueue(false, owner.id), () => room.switchAutoQueue(true, owner.id)],
  ["rests", () => room.tick(T0 + 3 * HOUR), () => room.noteActivity(T0 + 3 * HOUR)],
] as const)("refuses a pick that arrives after auto queue %s, then stays quiet until someone adds a song", (_, stop, restart) => {
  play("a"); ask("x"); stop(); const before = room.toSnapshot();
  expect(offer("x")).toEqual({ ok: false, reason: "not-needed" }); expect(room.toSnapshot()).toEqual(before); expect(waiting()).toEqual([]);
  reload(); restart(); room.reportEnded(playId("a")); expect(room.wantsAutoPick).toBe(false); play("b"); expect(room.wantsAutoPick).toBe(true);
});
test("switching auto queue off drops its waiting pick", () => { play("a"); pick("x"); room.switchAutoQueue(false, owner.id); expect(waiting()).toEqual([]); expect(room.wantsAutoPick).toBe(false); expect(room.switchAutoQueue(false, owner.id).events).toEqual([]); });
test("does not offer a removed auto pick again", () => { play("a"); pick("x"); room.removeSong(entryId("x"), owner.id); expect(pick("y", "x")).toEqual({ ok: false, reason: "nothing-suitable" }); });
test.each([-1, 101, 50.5])("refuses volume %d", (n) => expect(room.setVolume(n)).toEqual({ ok: false, reason: "out-of-range" }));
test("a refused action changes nothing", () => { play("a"); const before = room.toSnapshot(); expect(room.moveSong(entryId("a"), 0, owner.id).ok).toBe(false); expect(room.toSnapshot()).toEqual(before); });
test("survives being saved and restored mid-song", () => { play("a"); addOnly("b"); room.openVote(ana.id, T0); expect(Room.restore(roundTrip(room.toSnapshot())).toSnapshot()).toEqual(room.toSnapshot()); });
test("a full party's room stays small enough to load for every event", () => {
  for (let g = 0; g < 20; g++) { const by = personId(`guest-${g}`); room.arrive({ id: by, name: "n".repeat(30), picture: "p".repeat(100) }, T0);
    for (let i = 0; i < 5; i++) room.addSong({ entryId: entryId(`entry-${g}-${i}`.padEnd(36)), song: aSong(`song-${g}-${i}`, { title: "t".repeat(100), channel: "c".repeat(30) }), by }); }
  expect(waiting()).toHaveLength(100); expect(JSON.stringify(room.toSnapshot()).length).toBeLessThan(50_000);
});
```

- [ ] **Step 2: Write the failing voting tests**

```ts
test("skips at once when more than half of guests agree", () => { play("a"); room.openVote(ana.id, T0); const r = room.castVote(ben.id, "skip", T0); expect(types(r)).toEqual(["vote-closed", "song-skipped"]); expect(current()).toBeNull(); });
test.each([
  ["ends", () => room.reportEnded(playId("a"))], ["fails", () => room.reportFailed(playId("a"), "x")], ["is skipped by the owner", () => room.skip(owner.id)],
] as const)("when a song %s, its vote never touches the next one", (_, finish) => { play("a"); addOnly("b"); room.openVote(ana.id, T0); finish(); start("b"); expect(room.castVote(ben.id, "skip", T0)).toEqual({ ok: false, reason: "no-vote" }); expect(room.tick(T0 + MINUTE - 1).events).toEqual([]); expect(current()?.id).toBe("b"); });
test("a song that is still starting can be voted on", () => { addOnly("a"); start("a"); expect(room.openVote(ana.id, T0).ok).toBe(true); });
test("a guest arriving mid-vote is counted; the owner is not", () => { play("a"); room.openVote(ana.id, T0); room.arrive(cat, T0); room.arrive(owner, T0); expect(room.toSnapshot().voting.current?.guests).toHaveLength(3); });
test("reports totals without saying who voted which way", () => { play("a"); room.openVote(ana.id, T0); const { events } = room.tick(T0 + 30 * SECOND); expect(events).toEqual([{ type: "vote-closed", result: "keep", totals: { skip: 1, keep: 0 } }]); });
```

- [ ] **Step 3: Write the failing time tests**

```ts
test("fails a song that does not start within 60 seconds", () => { addOnly("a"); start("a"); expect(room.nextWakeAt).toBe(T0 + 60 * SECOND); expect(types(room.tick(T0 + 60 * SECOND))).toEqual(["song-failed"]); });
test("losing the player while starting is not a failure", () => { addOnly("a"); start("a"); room.playerLost(T0 + SECOND); expect(room.tick(T0 + HOUR).events).toEqual([]); room.playerReturned(T0 + HOUR); expect(room.nextWakeAt).toBe(T0 + HOUR + 60 * SECOND); });
test("wakes for a running vote", () => { play("a"); room.openVote(ana.id, T0); expect(room.nextWakeAt).toBe(T0 + 30 * SECOND); });
test("a late alarm lets a vote that passed first win over a later start timeout", () => { addOnly("a"); start("a"); room.arrive(cat, T0); room.arrive(dan, T0); room.openVote(ana.id, T0 + 20 * SECOND); room.castVote(ben.id, "skip", T0 + 20 * SECOND); expect(types(room.tick(T0 + 61 * SECOND))).toEqual(["vote-closed", "song-skipped"]); });
test("a late alarm applies a failed vote and then the start timeout", () => { addOnly("a"); start("a"); room.openVote(ana.id, T0 + 20 * SECOND); expect(types(room.tick(T0 + 61 * SECOND))).toEqual(["vote-closed", "song-failed"]); });
test("someone arriving before a late alarm does not change a vote that is over", () => { play("a"); room.openVote(ana.id, T0); room.arrive(cat, T0 + 31 * SECOND); expect(room.toSnapshot().voting.current?.guests).toHaveLength(2); });
test("rests auto queue after 3 quiet hours and wakes on activity", () => { play("a"); expect(types(room.tick(T0 + 3 * HOUR))).toEqual(["auto-queue-rested"]); expect(room.wantsAutoPick).toBe(false); expect(types(room.noteActivity(T0 + 4 * HOUR))).toEqual(["auto-queue-woke"]); expect(room.wantsAutoPick).toBe(true); });
test("any activity, such as a search or a refused song, moves both quiet deadlines", () => { play("a"); room.noteActivity(T0 + 2 * HOUR); expect(room.tick(T0 + 5 * HOUR - 1).events).toEqual([]); expect(types(room.tick(T0 + 5 * HOUR))).toEqual(["auto-queue-rested"]); expect(room.tick(T0 + 14 * HOUR - 1).ended).toBeNull(); expect(room.tick(T0 + 14 * HOUR).ended).toBe("inactive"); });
test("player reports and a page reconnecting by itself are not human activity", () => { play("a"); room.reportPosition(playId("a"), 10, T0 + HOUR); room.reportEnded(playId("a")); room.arrive(ana, T0 + HOUR); expect(room.toSnapshot().lastActivityAt).toBe(T0); });
test("ends after 12 quiet hours, even with the player connected", () => { expect(room.tick(T0 + 12 * HOUR - 1).ended).toBeNull(); expect(room.tick(T0 + 12 * HOUR).ended).toBe("inactive"); });
test("ends 4 hours after losing the player", () => { room.playerLost(T0 + HOUR); expect(room.tick(T0 + 5 * HOUR - 1).ended).toBeNull(); expect(room.tick(T0 + 5 * HOUR).ended).toBe("player-away"); });
test("ticking twice does no harm", () => { addOnly("a"); addOnly("b"); start("a"); room.tick(T0 + 60 * SECOND); const before = room.toSnapshot(); expect(room.tick(T0 + 60 * SECOND).events).toEqual([]); expect(room.toSnapshot()).toEqual(before); });
```

- [ ] **Step 4: Run** `pnpm test room`. Expected: FAIL.
- [ ] **Step 5: Implement.**
- [ ] **Step 6: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: add room rules`

---

### Task 10: Registry

**Files:** Create `attempt-limit.ts`, `pairings.ts`, `open-rooms.ts`, `registry.ts`. Test: `attempt-limit.test.ts`, `pairings.test.ts`, `open-rooms.test.ts`, `registry.test.ts`.

**Interfaces:**
- Produces:

```ts
type AttemptLimitSnapshot = { readonly failures: readonly (readonly [AttemptKey, readonly EpochMs[]])[] };
class AttemptLimit { // the maximum is passed in, so one class serves both kinds of code
  static empty(max: number): AttemptLimit; static restore(max: number, s: AttemptLimitSnapshot): AttemptLimit; toSnapshot(): AttemptLimitSnapshot;
  isBlocked(key: AttemptKey, now: EpochMs): boolean;
  recordFailure(key: AttemptKey, now: EpochMs): void; // also forgets every failure older than the window
}

type PairingsSnapshot = { readonly waiting: readonly { readonly code: Code; readonly playerId: PlayerId; readonly expiresAt: EpochMs }[];
  readonly paired: readonly (readonly [PersonId, PlayerId])[] };
class Pairings {
  static empty(): Pairings; static restore(s: PairingsSnapshot): Pairings; toSnapshot(): PairingsSnapshot;
  offerCode(playerId: PlayerId, code: Code, now: EpochMs): Outcome<"already-paired" | "code-taken", { readonly expiresAt: EpochMs }>; // replaces the player's earlier code
  claim(claim: { code: Code; by: PersonId; replace: boolean; now: EpochMs }): Outcome<"wrong-code" | "has-player", { readonly playerId: PlayerId; readonly replaced: PlayerId | null }>;
  unpair(ownerId: PersonId): PlayerId | null;
  playerOf(ownerId: PersonId): PlayerId | null; ownerOf(playerId: PlayerId): PersonId | null;
}

type OpenRoom = { readonly id: RoomId; readonly code: Code; readonly ownerId: PersonId };
type OpenRoomsSnapshot = { readonly rooms: readonly OpenRoom[] };
class OpenRooms {
  static empty(): OpenRooms; static restore(s: OpenRoomsSnapshot): OpenRooms; toSnapshot(): OpenRoomsSnapshot;
  open(room: OpenRoom): Outcome<"service-full" | "code-taken", { readonly room: OpenRoom; readonly isNew: boolean }>;
  close(id: RoomId): void;
  ofOwner(ownerId: PersonId): OpenRoom | null;
  find(code: Code): OpenRoom | null;
}

type RegistrySnapshot = { readonly pairings: PairingsSnapshot; readonly openRooms: OpenRoomsSnapshot;
  readonly wrongPairingCodes: AttemptLimitSnapshot; readonly wrongRoomCodes: AttemptLimitSnapshot };
class Registry {
  static empty(): Registry; static restore(s: RegistrySnapshot): Registry; toSnapshot(): RegistrySnapshot;
  offerPairingCode(playerId: PlayerId, code: Code, now: EpochMs): ReturnType<Pairings["offerCode"]>;
  pair(claim: { code: Code; by: PersonId; attemptKey: AttemptKey; replace: boolean; now: EpochMs }): Outcome<"too-many-attempts" | "wrong-code" | "has-player", { readonly playerId: PlayerId; readonly replaced: PlayerId | null; readonly endedRoom: OpenRoom | null }>;
  unpair(ownerId: PersonId): { readonly unpaired: PlayerId | null; readonly endedRoom: OpenRoom | null };
  startRoom(room: OpenRoom, isPlayerOnline: boolean): Outcome<"no-player" | "player-offline" | "service-full" | "code-taken", { readonly room: OpenRoom; readonly isNew: boolean }>;
  closeRoom(id: RoomId): void; // room ended, or starting it failed; safe to repeat
  findRoom(code: Code, attemptKey: AttemptKey, now: EpochMs): Outcome<"too-many-attempts" | "no-such-room", { readonly room: OpenRoom }>;
  recordWrongCode(kind: "pairing" | "room", attemptKey: AttemptKey, now: EpochMs): void;
  whereToGo(playerId: PlayerId): "unpaired" | "wait" | OpenRoom;
}
```

`pair` and `findRoom` only check. After `wrong-code` or `no-such-room` the use case must call `recordWrongCode` and save. The Registry may keep account IDs only for owners with a player or an open room, so attempts are counted by `AttemptKey`: the caller derives it from the account ID with a secret, the same every time.

- [ ] **Step 1: Write the failing tests.** `pairUp(owner, player)` offers a code and claims it. `keyA` and `keyB` are attempt keys. `guess(key, code)` calls `pair` for Ana with that key.

```ts
// attempt-limit.test.ts
test("blocks one key after too many failures, for 10 minutes", () => { for (let i = 0; i < 5; i++) limit.recordFailure(keyA, T0); expect(limit.isBlocked(keyA, T0)).toBe(true); expect(limit.isBlocked(keyB, T0)).toBe(false); expect(limit.isBlocked(keyA, T0 + 10 * MINUTE)).toBe(false); });
test("forgets old failures", () => { limit.recordFailure(keyA, T0); limit.recordFailure(keyB, T0 + HOUR); expect(limit.toSnapshot().failures).toHaveLength(1); });
test("still blocks after being saved and restored", () => { for (let i = 0; i < 5; i++) limit.recordFailure(keyA, T0); expect(AttemptLimit.restore(5, roundTrip(limit.toSnapshot())).isBlocked(keyA, T0)).toBe(true); });

// pairings.test.ts
test("a code works once", () => { p.offerCode(player1, code, T0); expect(claim(ana)).toMatchObject({ ok: true, playerId: player1, replaced: null }); expect(claim(ben)).toEqual({ ok: false, reason: "wrong-code" }); });
test("a code expires after 10 minutes, and refusing it changes nothing", () => { p.offerCode(player1, code, T0); const before = p.toSnapshot(); expect(claim(ana, { now: T0 + 10 * MINUTE })).toEqual({ ok: false, reason: "wrong-code" }); expect(p.toSnapshot()).toEqual(before); expect(p.offerCode(player2, code, T0 + 10 * MINUTE).ok).toBe(true); });
test("gives no code to a paired player, nor one another player shows", () => { pairUp(ana, player1); expect(p.offerCode(player1, code, T0)).toEqual({ ok: false, reason: "already-paired" }); p.offerCode(player2, code, T0); expect(p.offerCode(player3, code, T0)).toEqual({ ok: false, reason: "code-taken" }); });
test("pairings survive being saved and restored", () => { pairUp(ana, player1); p.offerCode(player2, code, T0); expect(Pairings.restore(roundTrip(p.toSnapshot())).toSnapshot()).toEqual(p.toSnapshot()); });
test("a new code replaces the player's earlier one", () => { p.offerCode(player1, code, T0); p.offerCode(player1, code2, T0); expect(claim(ana)).toEqual({ ok: false, reason: "wrong-code" }); });
test("replacing a player needs confirmation and does not use up the code", () => { pairUp(ana, player1); p.offerCode(player2, code, T0); expect(claim(ana)).toEqual({ ok: false, reason: "has-player" }); expect(claim(ana, { replace: true })).toMatchObject({ ok: true, playerId: player2, replaced: player1 }); expect(p.ownerOf(player1)).toBeNull(); });

// open-rooms.test.ts
test("opens at most 20 rooms, and one more when a place is free", () => { for (let i = 0; i < 20; i++) expect(rooms.open(roomNo(i)).ok).toBe(true); expect(rooms.open(roomNo(20))).toEqual({ ok: false, reason: "service-full" }); rooms.close(roomNo(3).id); expect(rooms.open(roomNo(20)).ok).toBe(true); });
test("leads an owner back to their open room, even when full", () => { for (let i = 0; i < 20; i++) rooms.open(roomNo(i)); expect(rooms.open({ ...roomNo(99), ownerId: roomNo(0).ownerId })).toEqual({ ok: true, room: roomNo(0), isNew: false }); });
test("refuses a code that is in use", () => { rooms.open(roomNo(0)); expect(rooms.open({ ...roomNo(1), code: roomNo(0).code })).toEqual({ ok: false, reason: "code-taken" }); });
test("a wrong code and an ended room look the same", () => { rooms.open(roomNo(0)); expect(rooms.find(roomNo(0).code)).toEqual(roomNo(0)); rooms.close(roomNo(0).id); expect(rooms.find(roomNo(0).code)).toBeNull(); expect(rooms.find(roomNo(1).code)).toBeNull(); });
test("open rooms survive being saved and restored", () => { rooms.open(roomNo(0)); expect(OpenRooms.restore(roundTrip(rooms.toSnapshot())).toSnapshot()).toEqual(rooms.toSnapshot()); });

// registry.test.ts
test("needs a paired player that is online", () => { expect(reg.startRoom(room1, true)).toEqual({ ok: false, reason: "no-player" }); pairUp(ana, player1); expect(reg.startRoom(room1, false)).toEqual({ ok: false, reason: "player-offline" }); expect(reg.whereToGo(player1)).toBe("wait"); expect(reg.startRoom(room1, true).ok).toBe(true); expect(reg.whereToGo(player1)).toEqual(room1); });
test("leads an owner to their open room even when the player is offline", () => { pairUp(ana, player1); reg.startRoom(room1, true); expect(reg.startRoom({ ...room1, id: roomId("other") }, false)).toEqual({ ok: true, room: room1, isNew: false }); });
test("a wrong code changes nothing by itself, and once recorded leaves no account ID", () => { const before = reg.toSnapshot(); expect(guess(keyA, wrong)).toEqual({ ok: false, reason: "wrong-code" }); expect(reg.findRoom(wrong, keyA, T0)).toEqual({ ok: false, reason: "no-such-room" }); expect(reg.toSnapshot()).toEqual(before); reg.recordWrongCode("pairing", keyA, T0); expect(JSON.stringify(reg.toSnapshot())).not.toContain(ana); });
test("stops guessing pairing codes after 5 wrong ones, even when a later guess is right", () => { for (let i = 0; i < 5; i++) reg.recordWrongCode("pairing", keyA, T0); reg.offerPairingCode(player1, code, T0); reg = Registry.restore(roundTrip(reg.toSnapshot())); expect(guess(keyA, code)).toEqual({ ok: false, reason: "too-many-attempts" }); expect(guess(keyB, code).ok).toBe(true); });
test("stops guessing room codes after 10 wrong ones, counted apart from pairing codes", () => { pairUp(ana, player1); reg.startRoom(room1, true); for (let i = 0; i < 9; i++) reg.recordWrongCode("room", keyA, T0); reg.recordWrongCode("pairing", keyA, T0); expect(reg.findRoom(room1.code, keyA, T0)).toEqual({ ok: true, room: room1 }); reg.recordWrongCode("room", keyA, T0); reg = Registry.restore(roundTrip(reg.toSnapshot())); expect(reg.findRoom(room1.code, keyA, T0)).toEqual({ ok: false, reason: "too-many-attempts" }); });
test("replacing or unpairing a player ends the owner's room", () => { pairUp(ana, player1); reg.startRoom(room1, true); reg.offerPairingCode(player2, code, T0); expect(reg.pair({ code, by: ana, attemptKey: keyA, replace: true, now: T0 })).toMatchObject({ endedRoom: room1 }); expect(reg.whereToGo(player1)).toBe("unpaired"); expect(reg.whereToGo(player2)).toBe("wait"); reg.startRoom(room1, true); expect(reg.unpair(ana)).toEqual({ unpaired: player2, endedRoom: room1 }); });
test("closing a room keeps the pairing and frees the code", () => { pairUp(ana, player1); reg.startRoom(room1, true); reg.closeRoom(room1.id); reg.closeRoom(room1.id); expect(reg.whereToGo(player1)).toBe("wait"); expect(reg.startRoom(room1, true)).toMatchObject({ ok: true, isNew: true }); });
test("survives being saved and restored", () => { pairUp(ana, player1); reg.startRoom(room1, true); expect(Registry.restore(roundTrip(reg.toSnapshot())).toSnapshot()).toEqual(reg.toSnapshot()); });
```

- [ ] **Step 2: Run** `pnpm test`. Expected: the four new files FAIL.
- [ ] **Step 3: Implement.** `offerCode` and `claim` treat expired codes as absent, and drop them only when they succeed. `pair` and `findRoom` check the limit before the code. `startRoom` returns an owner's existing room before checking that the player is online.
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add registry rules`

---

### Task 11: One whole evening

Proves the pieces work together, and that a room can be unloaded at any moment.

**Files:**
- Modify: `README.md`
- Test: `packages/core/test/domain/evening.test.ts`

- [ ] **Step 1: Write the test.** `step(action)` replaces `room` with `Room.restore(roundTrip(room.toSnapshot()))`, calls `tick`, runs the action, and adds the events of both to `log`. What a person does calls `noteActivity` before the action.

```ts
test("an evening plays through, with the room unloaded before every step", () => {
  // Owner, Ana, Ben and Cat arrive. Ana adds "a1" and "a2", then Ben adds "b1".
  // a1 plays and ends. During a2, Ana opens a vote; Ben votes skip, which passes it at once.
  // b1 plays; an auto pick "x" is asked for, offered and waits; b1 ends; x starts.
  // The player is lost for a minute and returns; x ends. Nobody returns for 12 hours.
  expect(startedTitles(log)).toEqual(["a1", "a2", "b1", "x"]);
  expect(log.filter((e) => e.type === "song-skipped")).toMatchObject([{ by: "vote", entry: { song: { title: "a2" } } }]);
  expect(log.filter((e) => e.type === "joined")).toHaveLength(4);
  expect(ended).toBe("inactive");
});
```

- [ ] **Step 2: Run** `pnpm test evening`. Expected: PASS. If it fails, the fault is in an entity: add the missing test to that entity's file, then fix it there.
- [ ] **Step 3:** Set the README status to "Domain core built and tested. Nothing to run yet."
- [ ] **Step 4: Run** `pnpm check`. Expected: PASS.
- [ ] **Step 5: Commit** `test: play one whole evening through the domain`, push, and open a pull request into `dev` with the `pnpm check` output and the Task 2 rule proofs.

---

## Not in this plan

Each needs its own plan, in this order: use cases and ports; cloud, player and plain page, including the usage measurement; page design, big screen, installer and updates. These design rules wait for them: the 15-second search limit, search rate, link parsing, Google sign-in, credentials, storing the log, and the player's `yt-dlp` updates.

The use case plan must also keep the two duties this plan gives it: the one order for every event (Task 9), and recording wrong codes (Task 10).

## Accepted residuals

| ID | What happens | Why it is accepted |
|---|---|---|
| RP2 | A mix entry of unknown length is never picked automatically. | It cannot be shown to be under 10 minutes; people can still add it. |
| RP4 | A pick is lost if the lookup never answers, or if auto queue is switched off or rests in the few seconds it takes. The room then stays quiet until someone adds a song. | Same as any failed pick in the design. An answer that arrives after a reconnect is still taken. |
| RP5 | Old attempt keys stay stored until the next wrong code of that kind. | They are not account IDs and no longer block anyone. |

## Changes after the final review

The code differs from the signatures above in these places. The code is what counts.

- `skip`, `openVote` and `castVote` take the play the person saw, and refuse any other with `stale-play`. Design 7.9 requires it.
- `playerReturned` takes the play the player says it is still playing, or `null`. If that is not the current play, the room asks for it again from where it was when the player was lost, with a new 60-second deadline. `PlaySnapshot` gained `hasStarted` and `positionAtLoss` for this. A play that ended while the player was away must be reported before the return.
- Auto queue's state lives in its own class, `AutoQueue`.
- The use case and player plans must make a song that is paused while loading still answer "started", or it fails after 60 seconds.
