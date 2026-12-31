# First Song Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A song added from a phone or office computer is heard on the owner's speaker, through real Cloudflare, Google and Brave.

**Architecture:** The Registry and each Room are Durable Objects that run the existing use cases on their own record and ask each other through named steps. A Worker verifies who is asking and passes connections on. The player is a Node program that obeys playback commands through a local page in Brave.

**Tech Stack:** Node.js 24, pnpm 11.4.0, strict TypeScript, Vitest 5, Biome, dependency-cruiser. New: Wrangler 4.177.0, `@cloudflare/vitest-plugin` 1.13.2, Vite, Preact, Valibot, and happy-dom for page tests only.

**Spec:** [First song design](../specs/2026-12-31-first-song-design.md), within the [room design](../specs/2026-12-28-shared-speaker-room-design.md) and the [use cases specification](../specs/2026-12-29-use-cases-and-ports.md). Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Begin only after the Product Owner approves this plan. Branch `feature/first-song` from `dev` once the design and this plan are merged there.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Signatures, message fields, values and named tests here are fixed. Bodies and private helpers are the Builder's.
- Pin exact dependency versions. No dependency beyond the list above.
- Verified identity comes from the Worker or a connection's attachment, never from message text. Everything from outside is `unknown` until a protocol schema accepts it.
- Never log a secret, cookie, token, email or full account ID.
- No automated test contacts Cloudflare, Google or YouTube.
- Nobody deploys, or types a secret, except as Tasks 11 and 12 say.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, commit only the task's files with the message given.

## Review Focus

- A name with Vietnamese letters or an emoji survives from Google to the queue on another person's screen. (Task 6)
- A computer that slept reconnects as soon as it wakes, instead of waiting out a long delay. (Task 10)
- Two copies of the player run with the same identity: the older one stops with a clear message, and they do not keep disconnecting each other. (Task 7)
- A link copied from a phone's browser (`m.youtube.com/watch`) or with spaces around it works; a Shorts link is refused with a clear message. (Task 6)
- Someone clicks Add twice quickly: one song is added and no error is shown. (Task 10)

## Where each use case runs

| Object | Runs |
|---|---|
| Registry | `offerPairingCode`, `pairPlayer`, `readPairing`, `routePlayer`, `startRoom`, `settleStart`, `closeRoom`, `joinRoom`, `wakeRegistry`, and the new `releasePlace` |
| Room | everything built on `runRoomEvent`, `readActivity`, `finishClosing`, and the new `createRoom`, `isRoomLive`, `letIn`, `closeOwnRoom` |

`replacePlayer` and `unpairPlayer` also belong to the Registry but get no route in round 1.

## File map

| Task | Creates | Changes |
|---|---|---|
| 1 | core ports `room-steps.ts`, `registry-steps.ts`; use cases `create-room.ts`, `is-room-live.ts`, `let-in.ts`, `close-own-room.ts`, `release-place.ts` | `messages.ts`, `start-room.ts`, `settle-start.ts`, `close-room.ts`, `finish-closing.ts`, `join-room.ts`, `route-player.ts`, the `deps` type of every other use case, `test/usecases/world.ts` and the tests named in Task 1 |
| 2 | `packages/protocol/` | root `package.json`, `packages/core/package.json` |
| 3 | `apps/cloud/`: `wrangler.jsonc`, `src/room-storage.ts`, `src/registry-storage.ts`, `src/room-object.ts`, `src/registry-object.ts`, `src/worker.ts` | root scripts, `tsconfig.base.json`, `biome.json`, Vitest configuration |
| 4 | `src/signed-value.ts`, `src/session.ts`, `src/google-sign-in.ts` | `src/worker.ts` |
| 5 | `src/player-identity.ts`, `src/waiting-players.ts`, `src/limits.ts` | `src/registry-object.ts`, `src/worker.ts` |
| 6 | `src/video-link.ts`, `src/room-pages.ts`, `src/room-player.ts` | `src/room-object.ts`, `src/worker.ts` |
| 7 | `apps/player/`: `src/identity.ts`, `src/speaker.ts`, `src/report-outbox.ts`, `src/cloud-connection.ts` | |
| 8 | `apps/player/src/yt-dlp.ts`, `src/yt-dlp-install.ts` | |
| 9 | `apps/player/src/sound-server.ts`, `src/sound-page.html`, `src/browser.ts`, `src/main.ts` | |
| 10 | `apps/web/` | `wrangler.jsonc`, root scripts |
| 11 | `docs/checks/<date>-first-song.md` | `README.md`, `wrangler.jsonc` |
| 12 | `apps/cloud/probe/`, `docs/checks/<date>-early-usage.md` | `wrangler.jsonc` |

---

### Task 1: Let each object change only its own record

**Interfaces — Produces**

```ts
// src/ports/room-steps.ts: what the Registry may ask of a room. Each call is one step inside that room.
export type NewRoom = { readonly place: OpenRoom; readonly owner: Profile; readonly pairing: PairingId };
export type RoomSteps = {
  create(room: NewRoom): Promise<void>;                 // rejects if the ID was used
  isLive(id: RoomId): Promise<boolean>;                 // passes time first, so an expired room ends
  letIn(id: RoomId, profile: Profile): Promise<boolean>; // false if the room has ended or never existed
  close(id: RoomId): Promise<"closed" | "missing">;     // "closed" only after release and deletion
};
// src/ports/registry-steps.ts: what a room may ask of the Registry
export type RegistrySteps = { releasePlace(id: RoomId): Promise<void> }; // safe to repeat

// src/usecases/messages.ts
export type RoomDeps = Pick<Deps, "rooms" | "connections" | "delivery" | "registrySteps" | "now" | "newId">;
export type RegistryDeps = Pick<Deps, "registry" | "players" | "roomSteps" | "now" | "newId" | "randomBytes">;
```

- `Deps` gains `roomSteps: RoomSteps` and `registrySteps: RegistrySteps`. Every use case takes `RoomDeps` or `RegistryDeps` by the table above, so the compiler refuses a crossing. No function takes the whole `Deps`.
- New step functions, one file each: `createRoom(deps: RoomDeps, room: NewRoom): Promise<void>`, `isRoomLive(deps: RoomDeps, id: RoomId): Promise<boolean>`, `letIn(deps: RoomDeps, id: RoomId, profile: Profile): Promise<boolean>`, `closeOwnRoom(deps: RoomDeps, id: RoomId): Promise<"closed" | "missing">`, `releasePlace(deps: RegistryDeps, id: RoomId): Promise<void>`.
- `finishClosing(deps: RoomDeps, id)`: `registrySteps.releasePlace`, then `rooms.remove`. The room's record outlives its place, as now.
- `joinRoom` answers `{ ok: true, room }` without a view. The page gets its first view when it connects.

**How `closeRoom(deps: RegistryDeps, id)` works now**

1. `roomSteps.close(id)`. On `"closed"`, done.
2. On `"missing"`: if the place is still in `starting`, release it. A published place stays for now, because the room may have been created since step 1.
3. `roomSteps.close(id)` once more, whatever step 2 found, so that a room created meanwhile is gone when `closeRoom` answers. On `"closed"`, done.
4. Missing again: release the place if one is left. The room is gone for good, or its creator finds the place gone and ends it, as now.

- [ ] In `world.ts`, wire both step ports to the step functions, using the world's own `deps`. Each crossing counts one `#step()` before it starts and one after it finishes, so a stop can lose the request or only the answer. Three tests name a fixed `stopAfter` (`start-room.test`, `replace-player.test`, `connect-player.test`): change the number to reach the same point their comment describes.
- [ ] Tests that replace `rooms.change`, `rooms.remove` or `registry.change` in copied `deps` must still intercept the crossings. Add `World.with(changes: Partial<Deps>): Deps`, whose step ports run on the changed dependencies, and use it where such a test now spreads `w.deps` (`start-room.test`, `replace-player.test`, `connect-player.test`, `end-room.test`). Change only this arrangement; keep every scenario and assertion.
- [ ] In `join-room.test.ts`, "joining answers the room and the person's view, and is activity" becomes "joining answers the room and is activity": the check of the view moves to the `connectMember` that follows. This is the only assertion that may move.
- [ ] Add to `end-room.test.ts` and `start-room.test.ts`:

```ts
test("a lost answer to creating a room still ends with one usable room or none", async () => {
  await atEveryStop(paired2, ({ world }) => startRoom(world.deps, owner), async ({ world }) => {
    await world.advance(CLEANUP_RETRY_MS);
    expect(world.rooms.size).toBe(world.registry.registry.openRooms.rooms.length);
    const again = await startRoom(world.deps, owner);
    expect(again).toMatchObject({ ok: true });
    expect(world.rooms.size).toBe(1);
  });
});
test("closing is not reported as done while the place cannot be released", async () => {
  const p = await party();
  p.world.isRegistryDown = true; // every registry.change rejects, not only the next one
  await expect(closeRoom(p.world.deps, p.room)).rejects.toThrow();
  p.world.isRegistryDown = false;
  expect(p.world.record(p.room).isClosing).toBe(true);
  await p.world.advance(CLEANUP_RETRY_MS);
  expect(p.world.rooms.has(p.room)).toBe(false);
});
```

`paired2` is `async () => ({ world: await paired() })`. Apart from the one named above, every existing assertion must pass unchanged. If one cannot, stop: that is a design question.

- [ ] Also prove: a room created between steps 1 and 2 of `closeRoom` has no record at the moment `closeRoom` answers, before its creator goes on; `letIn` stopped at every point leaves the person a member or not, and joining again works.

- [ ] Add a type test: `runRoomEvent` given `RegistryDeps`, and `changeRegistry` given `RoomDeps`, are errors (`// @ts-expect-error`).
- [ ] Commit `refactor: let rooms and the registry change only themselves`.

### Task 2: One definition of every message

**Interfaces — Produces** (`packages/protocol/src/`, package `@lmq/protocol`; `exports: { "./*": "./src/*" }` here and in `@lmq/core`)

Every schema is a Valibot `variant` on `type` with a type of the same name. Unknown fields are dropped. IDs and commands are 1 to 64 characters, titles and channels up to 300, names up to 100.

| File | Export | Messages |
|---|---|---|
| `from-page.ts` | `FromPage` | `ask-link {command, link ≤ 2048}`, `add-song {command, lookup, videoId}`, `end-room {command}` |
| `to-page.ts` | `ToPage` | `welcome {who, expiresAt}`, `room {view}`, `results {lookup, videos ≤ 10}`, `lookup-failed {lookup, reason}`, `answer {command, refused: string or null}`, `room-ended` |
| `from-player.ts` | `FromPlayer` | `hello {held}`, `started {report, play}`, `ended {report, play}`, `failed {report, play, why}`, `position {play, seconds, number}`, `found {lookup, videos ≤ 10 or null}`, `new-code`. `held` is null or core's `HeldPlay`, all five states |
| `to-player.ts` | `ToPlayer` | from the Registry: `pairing-code {code, expiresAt}`, `waiting`, `reconnect`; from a room: `in-room {room}`, `playback`, `resolve`, `search`, `find-mix`, `room-ended`, `received {report}`, fields as in core's `RoomMessage` |
| `failure-reasons.ts` | `FAILURE_REASONS` | the only texts `why` may hold: "This song cannot be played outside YouTube", "This song is not available", "The song took too long to start", "The player had a problem" |
| `connection.ts` | constants, `reconnectDelay` | see below |

- `connection.ts`: `PLAYER_VERSION = 1`, `PLAYER_VERSION_HEADER = "x-player-version"`, `KEEP_ALIVE = { ask: "ping", answer: "pong", everyMs: 60_000, lostAfterMs: 10_000 }`, `CLOSED = { sessionOver: 4001, notAMember: 4003, roomEnded: 4004, outdated: 4005, replaced: 4009, badMessage: 4010 }`.
- `reconnectDelay(attempt: number, random: number): number`: attempt 0 gives 1,000 ms; the ceiling doubles up to 30,000; the result lies between half the ceiling and the ceiling, never under 1,000.
- `parseMessage<S>(schema: S, text: string): Output<S> | null`: null for invalid JSON or an invalid message. Never throws.
- `who` is an opaque value that is the same for the same person and reveals nothing.

- [ ] Tests: each message type round-trips, with every held state and `hadStarted` both true and false; `parseMessage` gives null for `"{"`, `"null"`, an unknown type, a missing field and a 65-character command; a video ID with 10 characters or a leading `--` is refused unless it has exactly 11 allowed characters; `reconnectDelay(0, 0) === 1000`, `reconnectDelay(9, 1) === 30000`.
- [ ] Add the package to `check:types`. Commit `feat: define every message once`.

### Task 3: Rooms and the Registry survive on Cloudflare

**Interfaces — Produces**

- `wrangler.jsonc`: name `music-queue`, no `account_id` (the Product Owner keeps it out of the public repository: it is `CLOUDFLARE_ACCOUNT_ID` in the ignored `apps/cloud/.env`), `compatibility_date` `2026-12-01`, `nodejs_compat` off, SQLite classes `RoomObject` (`ROOMS`) and `RegistryObject` (`REGISTRY`), vars `PUBLIC_URL` and `GOOGLE_CLIENT_ID` with the values in section 8 of the specification, required secrets `GOOGLE_CLIENT_SECRET` and `SESSION_KEY`.
- `createRoomStorage(storage: DurableObjectStorage): RoomStore & { load(): RoomRecord | null }`
- `createRegistryStorage(storage: DurableObjectStorage): RegistryStore`
- `RoomObject` RPC methods: `create`, `isLive`, `letIn`, `close`, exactly `RoomSteps`. `RegistryObject` RPC method: `releasePlace`. The one Registry is `REGISTRY.idFromName("registry")`; a room is `ROOMS.idFromName(roomId)`.

**Fixed decisions**

- Tables: `room(one INTEGER PRIMARY KEY CHECK (one = 1), record TEXT)`, `log(cursor INTEGER PRIMARY KEY, at INTEGER, event TEXT)`, `registry(one, record)`. Created on the first save only, so an unknown room stores nothing.
- `change` reads, runs `apply`, and writes the rows **and** calls `setAlarm` or `deleteAlarm` inside one `transactionSync`, with no `await` anywhere, so nothing else runs in between. Tried on 2026-12-31 in Cloudflare's local runtime: an exception after both undoes both, for setting and for deleting an alarm. The alarm is skipped when it equals the last one this instance stored. `remove` is `deleteAll()`.
- After a save, delete log rows with `cursor <= newest - LOG_ENTRIES_KEPT`.
- `alarm()` calls `wakeRoom` or `wakeRegistry`. If that rejects, set the alarm to now + `CLEANUP_RETRY_MS` instead of relying on Cloudflare's six retries. The room's ID comes from its saved record.
- Never use `blockConcurrencyWhile` around a call to the other object: closing calls back.
- `newId` is `crypto.randomUUID`, `randomBytes` gives 32 bytes, `now` is `Date.now`.

- [ ] Set up: Vitest `projects`, one for `apps/cloud` with `cloudflareTest({ wrangler: { configPath }, miniflare: { bindings } })` and one for everything else. This arrangement was tried and works. Add `erasableSyntaxOnly: true` to `tsconfig.base.json`. Commit the types `wrangler types` generates and exclude that one file from Biome. `check:layers` covers `packages apps`. Prove once by hand that a forbidden import from `apps/web` to `apps/cloud` fails `pnpm check`, then remove it.
- [ ] Tests, in Cloudflare's local runtime:

```ts
test("a room saved before unloading is the same after", ...)       // record, log and alarm are equal after evictDurableObject
test("an unknown room is not live and stores nothing", ...)        // no tables afterwards
test("a failure after rows and alarm were written undoes all of them", ...) // both objects, setting and clearing the alarm, checked after unloading; the call rejects and nothing is sent
test("an alarm that cannot finish is set again", ...)              // releasePlace fails once
test("two owners asking for the last place get one room", ...)     // 19 open rooms, two parallel starts
test("a room closes while the Registry is waiting for it", ...)    // closeRoom from the Registry finishes, place and record gone
test("the log keeps the newest 500 entries", ...)
```

- [ ] Commit `feat: keep rooms and the registry on Cloudflare`.

### Task 4: Sign in with Google

**Interfaces — Produces**

- `signValue(purpose: "session" | "sign-in" | "attempt" | "who", value: string, key: string): Promise<string>` and `readSigned(purpose, text, key): Promise<string | null>`: HMAC-SHA-256, base64url, constant-time comparison. A value signed for one purpose is invalid for another.
- `type Session = { readonly profile: Profile; readonly expiresAt: EpochMs }`, `readSession(request: Request, key: string, now: EpochMs): Promise<Session | null>`, `sessionCookie(session, key): Promise<string>`, `keyedHash(purpose: "attempt" | "who", person: PersonId, key): Promise<string>`.
- Routes: `GET /auth/google/start?return=<path>`, `GET /auth/google/callback`, `POST /auth/sign-out`, `GET /api/me` answering `{ name, who, expiresAt }` or 401.
- `isFromOurPages(request: Request, publicUrl: string): boolean`: the `Origin` header equals `PUBLIC_URL`. Required for every POST and every page connection; otherwise 403.

**Fixed decisions**

- Scope `openid profile`; authorization code with PKCE S256; `state` and `nonce` of 32 random bytes. They and the return path live in cookie `__Host-sign-in`, 10 minutes. The callback always clears it.
- Session cookie `__Host-session`: `HttpOnly; Secure; SameSite=Lax; Path=/`, 30 days.
- ID token claims: `iss` is `https://accounts.google.com` or `accounts.google.com`, `aud` is our client, `exp` in the future, `nonce` matches. `name` missing or blank becomes "Guest"; names are cut to 100 characters without splitting one.
- The return path must begin with one `/`, not `//` or `/\`, and stay on `PUBLIC_URL` when resolved; otherwise `/`.
- A failed sign-in returns to `/?sign-in=failed` and logs only which check failed.

- [ ] Tests with a stand-in token endpoint, one each: success returns to `/r/ABCDEF`; wrong state; wrong nonce; expired token; wrong audience; a second use of the same callback; return addresses `//evil.example`, `/\evil.example` and `https://evil.example` all lead to `/`; no name gives "Guest"; a changed cookie is refused; a sign-in cookie is not a session; a POST without our `Origin` is 403.
- [ ] Commit `feat: sign in with Google`.

### Task 5: Pair a player, start and join a room

**Interfaces — Produces**

- `playerIdOf(secret: string): Promise<PlayerId>`: lower-case hex SHA-256 of a 43-character base64url secret; anything else is refused with 401. The player sends it as `Authorization: Bearer <secret>`.
- Worker routes, all needing a session except the player's: `GET /api/speaker` → `{ isPaired, room: RoomId | null }`; `POST /api/pair {code}`; `POST /api/rooms` → `{ room }`; `POST /api/join {code}` → `{ room }`; `GET /api/player`, a WebSocket. Refusals are `{ refused: <reason> }` with status 409, or 429 for `too-many-attempts`. A rejected use case is 503 `{ refused: "try-again" }`.
- `RegistryObject` RPC: `speakerOf(person)`, `pair(claim)`, `start(profile)`, `join(request)`, `route(player)`, plus `fetch` for a waiting player's WebSocket.
- `limits.ts`: `UNPAIRED_PLAYERS_WAITING = 50`.

**How a player connects**

1. The Worker checks the version. If it differs from `PLAYER_VERSION`, it accepts the socket itself and closes it at once with `outdated`, because a program cannot see the status of a refused WebSocket. Then it checks the secret and asks `route`.
2. A room: forward to that `RoomObject` with a new request whose only identity is one header the Worker sets, `x-verified`, holding `encodeURIComponent` of the JSON. Never copy the client's headers.
3. Otherwise forward to the Registry. It accepts the socket, closes any older one of that player with `replaced`, and **only then** routes again: unpaired → `pairing-code`; waiting → `waiting`; a room → `reconnect`.

- A 51st unpaired player is refused with 503 before its socket is accepted.
- `players.send` turns both `go-to-room` and `get-pairing-code` into `reconnect`. `isOnline` means an open socket of that player at the Registry.
- `new-code` offers a new code. If the player has been paired meanwhile, answer `waiting`.
- The offered code is kept in the socket's attachment. After a successful pairing, the socket showing that code gets `waiting` and no longer counts as unpaired.
- A typed code that `parseCode` refuses gets the ordinary wrong-code answer.

- [ ] Tests: the whole path from an unpaired player to `reconnect` after its owner starts a room; a room started between routing and accepting is not missed; the fifth wrong code blocks and the stored record contains no account ID; an unloaded Registry still knows who is online; a second connection of one player replaces the first; the 51st unpaired player is refused while a paired one is accepted; starting with the player offline says `player-offline`; an old version sees the `outdated` close code; a client's own `x-verified` header is ignored.
- [ ] Commit `feat: pair a player and open rooms`.

### Task 6: Pages and the player meet in a room

**Interfaces — Produces**

- `videoIdFromLink(text: string): VideoId | null`: trims; `http` or `https`; hosts exactly `youtube.com`, `www.youtube.com`, `m.youtube.com`, `music.youtube.com` with path `/watch` and one `v`, or `youtu.be/<id>`. Everything else is null, including playlist-only links and Shorts.
- Worker route `GET /api/rooms/:room/page?deliberate=1`, a WebSocket needing a session and our `Origin`.
- `RoomObject.fetch` accepts both kinds of socket. Attachments: `{ kind: "page", connection, profile, expiresAt }` and `{ kind: "player", connection, player, pairing, hasSaidHello }`.
- `connections.inRoom` lists open sockets of kind page. `delivery.send` calls `socket.send` at once, without waiting. To pages it drops core's `log` messages, which round 1 does not show. After `room-ended` it closes the socket with `CLOSED.roomEnded`.

**A page's connection:** accept, send `welcome`, call `connectMember`, send its `room` view and its kept `results`, all without waiting for anything else. `not-a-member` closes with that code; `room-ended` sends the message and closes. Each action is answered with `answer` while the connection is open. `room-ended` is the last message a page gets and settles all its unanswered actions, also the owner's own `end-room`, so nothing is sent after it. A link `videoIdFromLink` refuses is answered `not-a-video-link` without reaching the room's rules.

**A player's connection:** accept, send `in-room`. The first `hello` calls `connectPlayer`; if accepted, close the player's older sockets with `replaced`. Refused with `room-ended`: send `room-ended` and close. Refused with `not-the-player`: close with `notAMember`. Ignore other messages before a hello, and later hellos. `started`, `ended` and `failed` are answered `received` once saved, also when the play is no longer current. `find-mix` and `search` are passed on like any other message.

**Both:** `KEEP_ALIVE` is answered by `setWebSocketAutoResponse`. A message over 32 KB or one the schema refuses closes the connection with `badMessage`. A page's message at or after `expiresAt` closes it with `sessionOver` before anything else happens.

**An ended room:** once its data is removed, the object sends `room-ended` to every socket still open, whether or not it said hello, and closes it.

**Lost disconnects:** `webSocketClose` and `webSocketError` call `disconnectMember` or `disconnectPlayer`. Once per loaded instance, before its first event, and again after any disconnect that failed to save, compare the record with the open sockets and disconnect the player, or any person marked as here, who has none. The player counts as connected only if the socket with the recorded connection ID is open; another socket of the same player that has not said hello does not count. Do this outside the constructor's blocking section.

- [ ] Tests, in Cloudflare's local runtime with real sockets:

```ts
test("a pasted link becomes a playback command", ...)               // ask-link, resolve, found, results, add-song, playback; unload between every two messages
test("a disconnect lost while unloaded is noticed at the next event", ...) // first show the record still names a connection that is gone; then speaker offline, person away
test("a room that ends before the player's hello still sends the player away", ...)
test("a player with a former pairing is refused at hello and can report nothing", ...)
test("a page connecting during another event never sees an older view last", ...) // 50 interleaved connects and adds, each adding one song; the number of songs in the views one page gets, first view included, never falls
test("two tabs keep a person here until both close", ...)
test("an outsider and another room's member are refused", ...)
test("a message after the session expired changes nothing and closes the page", ...)
test("ending a room tells pages and player, then leaves no storage", ...) // the owner's page gets room-ended last, a clean close and no error, also when the Registry cannot release the place yet
test("a report repeated after a lost answer is received again and changes nothing", ...)
test("a name with Vietnamese letters and an emoji arrives unchanged", ...) // "Nguyễn Ánh 🎵"
```

- [ ] `video-link.test.ts`: a table with every accepted host, spaces around the link, `&list=` ignored, and refusals for `youtube.com/playlist`, `/shorts/`, `youtube.com.evil.example`, `evil.example/?u=youtube.com`, `javascript:` and an empty text.
- [ ] Commit `feat: connect pages and the player to a room`.

### Task 7: A player that obeys and reports

**Interfaces — Produces** (`apps/player/src/`; run by Node directly, no build)

```ts
// speaker.ts: no network, no browser, no clock of its own
export type Sound = {
  play(play: PlayId, videoId: VideoId, fromSeconds: number, isPaused: boolean): void;
  pause(): void; resume(): void; stop(): void; setVolume(percent: number): void;
};
export type SoundEvent = { readonly play: PlayId } & (
  | { readonly type: "started" | "ended" }
  | { readonly type: "failed"; readonly why: FailureReason }
  | { readonly type: "position"; readonly seconds: number });
export class Speaker {
  constructor(deps: { sound: Sound; report: (report: PlayReport) => void; now: () => number; later: (ms: number, run: () => void) => () => void });
  obey(command: PlaybackCommand): void;
  hear(event: SoundEvent): void;
  get held(): HeldPlay | null;
  forget(): void; // stops the sound and forgets the play, finished plays and highest number
}
// identity.ts
export function loadSecret(folder: string): Promise<string>; // creates 32 random bytes as base64url, file 0600, folder 0700
// report-outbox.ts: repeats started, ended and failed every 5 seconds, in order, until received
// cloud-connection.ts: connect, reconnectDelay, keep-alive, parsed messages
```

**Rules**

- Obey only a number above the highest seen. The same play keeps running and only pause and volume change. A finished or dropped play never starts again. No play means stop.
- 45 seconds after `play` without `started`, stop and report `failed` with "The song took too long to start".
- Report a position only when it differs by more than 2 seconds from the last known position plus the time since, counting no time while paused. Numbers rise from 1 again on every connection.
- `in-room` with a different room than before, `waiting`, `pairing-code` and `room-ended` call `forget()` and empty the outbox. A lost connection does not. After `in-room`, send `hello` with `held`, then the outbox with its original report numbers.
- `reconnect`, `room-ended` and any close except `replaced` connect again; the first two at once. `replaced` ends the program with "Another copy of this player has taken over." `outdated` ends it with "Update your player." Any other failure to connect is tried again.
- `find-mix` and `search` are answered `found` with `videos: null`. `resolve` uses Task 8.
- `pairing-code` is printed with the site's address. When it expires, send `new-code`.

- [ ] Tests for `Speaker`: replay the command lists of `follow` in core's `world.ts` cases (repeated, late, a volume change overtaking a skip) and expect the same started plays; a finished play is not restarted; `held` is right in all five states, with `hadStarted` false for a song that never sounded and true for one that failed later; pausing while loading still reports `started`; the 45-second limit; no position report during normal playing for an hour, one after a 5-second stall.
- [ ] Tests for the connection with a stand-in server on `127.0.0.1`: the room ends → music stops; the room ended while the player was away and it is told `waiting` → music stops; a lost connection → music continues and `hello` holds the play; a song that ended while disconnected, whose report is then repeated with the number it had before → the room moves on once; the first position report on a new connection has number 1; two copies → the older exits and the newer stays connected; an outdated version ends the program, while a refused connection is tried again; the secret appears in no output.
- [ ] Commit `feat: follow the room's playback commands`.

### Task 8: Song details from yt-dlp

**Interfaces — Produces**

- `lookUpVideo(run: RunProgram, videoId: VideoId): Promise<FoundVideo | null>`, `type RunProgram = (args: readonly string[]) => Promise<{ code: number; stdout: string }>`. Arguments, exactly: `--ignore-config --no-playlist --skip-download --dump-json -- https://www.youtube.com/watch?v=<id>`. 12-second limit, then the process is killed.
- Validate the output with Valibot: `id`, `title`, `channel` (or `uploader`, else ""), `duration` (null if absent), `live_status` or `is_live`. Cut title and channel to 300 characters. `isLive` is true for `is_live`, `is_upcoming` and `post_live`. An `id` other than the one asked for gives null.
- `installYtDlp(folder: string, fetch: typeof globalThis.fetch): Promise<string>`: if absent, download `yt-dlp_linux` (x64) or `yt-dlp_linux_aarch64` (arm64) and `SHA2-256SUMS` from `https://github.com/yt-dlp/yt-dlp/releases/latest/download/`, compare, then move into place with mode 0755. A mismatch deletes the download and stops with a clear message. Never use the system's own `yt-dlp`.

- [ ] Tests: the exact argument list; an ID starting with `-` stays after `--` and inside the address; a live stream; missing duration; broken JSON, exit code 1 and a hanging program give null; a wrong checksum leaves nothing behind; an interrupted download is not taken for a finished one.
- [ ] Commit `feat: find song details with yt-dlp`.

### Task 9: Sound through Brave

**Interfaces — Produces**

- `startSoundServer(onEvent: (event: SoundEvent) => void): Promise<{ address: string; sound: Sound; isPageOpen: () => boolean; close(): void }>`: listens on `127.0.0.1`, random port, every path under a 32-byte random part. Routes: the page; `events`, server-sent events carrying `Sound` calls; `report`, a POST carrying a `SoundEvent`, validated. Any other path, or a `Host` other than `localhost:<port>`, is 404. The page is opened as `localhost`: tried on 2026-12-31, YouTube refuses most record company songs with error 150 on a page at `127.0.0.1`, and plays them at `localhost`. Sends `Referrer-Policy: strict-origin-when-cross-origin`, because YouTube refuses a page that does not say where it is (error 153) and must not see the random part.
- `openBrowser(options: { program; profile; address; screen: Screen }): OpenedBrowser` with `--user-data-dir`, `--no-first-run`, `--autoplay-policy=no-user-gesture-required` and `--ozone-platform=x11`. No shell. Never `--headless` or a debugging pipe or port: tried on 2026-12-31, YouTube then stops every song within a minute (`docs/checks/2026-12-31-song-length.md`).
- `startScreen(): Promise<Screen>`: `Xvfb` on a free number, with or without a monitor. It ends by itself when the browser on it has gone.
- Closing: the page closes its own window when told to, or 10 seconds after it has lost the player program, and the browser then exits. The snap package ignores signals. If the page does not answer within 5 seconds, the screen is closed, then the browser is killed.
- `findBrowser(setting: string | undefined, path: string): { program: string; isSnap: boolean } | null`: finds a bare name through `PATH`, then follows links one at a time; it is a snap if any step lies under `/snap/`.
- `chooseProfile(isSnap: boolean, home: string): string`: `~/snap/brave/common/local-music-queue` for a snap, otherwise `~/.local/share/local-music-queue/browser`. A snap of another browser is refused.
- Within 30 seconds of opening, the browser must have written `Local State` in that folder. If not, it is using another profile: close it and refuse to start.
- Settings by environment: `MUSIC_QUEUE_ADDRESS` (default the address in the specification), `MUSIC_QUEUE_BROWSER` (default: the first of `brave-browser`, `/snap/bin/brave`). `main.ts` only wires.

**The page:** one YouTube player of 480 by 270. `started` means the state playing. Only while the room wants the song paused does cued or paused also count, including when the pause arrives after loading. A song that should play but is cued or paused is told to play again, and otherwise runs into the 45-second limit. `ended` counts only after `started`; events of an earlier play are dropped; a paused start cues instead of loading. An error after `started` is still `failed`. Errors: 101 and 150 → "cannot be played outside YouTube"; 2 and 100 → "not available"; others → "had a problem". It reports the position every 5 seconds to the player program only.

The browser opens only after the player's first `hello`, `waiting` or `pairing-code`. By then an older copy on the same machine has been told to stop, and commands wait until the page connects. If the browser exits within 5 seconds of opening, because the older copy still holds the profile, open it again, for at most 15 seconds. While `SingletonLock` in the profile names a running browser, do not open one: it would hand its page to that browser.

After that, if the browser exits, or its page has not connected within 30 seconds, print why and exit with code 1. On `SIGINT` or `SIGTERM`, close the page and wait for the browser to exit.

- [ ] Tests: wrong `Host`, wrong random part and a bad report are refused; commands sent before the page connects arrive once it does; `findBrowser` for `brave` in `PATH`, the full snap path and a package install; `chooseProfile`; a browser that never writes its profile is closed; a stand-in browser that refuses a profile in use is opened again once the older copy has gone; the argument list; page logic with a stand-in for YouTube's player covering every rule above, above all an unpaused song that stays cued, a start that is meant to be paused, and an error after the start.
- [ ] By hand, with the Product Owner's agreement because it makes sound: play two songs in a row on this machine, stop the player with Ctrl+C, see that no process with this profile is left and that the owner's own Brave was not touched. Start a second copy while the first plays: one working player and one browser remain. Record it in Task 11's file.
- [ ] Commit `feat: play songs through Brave`.

### Task 10: Plain pages

**Interfaces — Produces** (`apps/web/`, Vite build into `apps/web/dist`, served by the Worker's static files)

- `wrangler.jsonc` assets: directory `../web/dist`, `not_found_handling: "single-page-application"`, `run_worker_first: ["/api/*", "/auth/*"]`. A `_headers` file sets `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'` and `Referrer-Policy: same-origin`.
- `RoomConnection` (plain class, given `openSocket`, `later`, `now`, `random`): `state: { status: "connecting" | "open" | "ended" | "not-a-member" | "signed-out"; view: RoomView | null; lookup: … }`, `ask(link)`, `add(videoId)`, `end()`, `wake()`, `close()`, `onChange`.
- `remembered-rooms.ts`: code → room ID in `localStorage`, newest 20. `signed-out.ts`: `BroadcastChannel("session")`. `wording.ts`: every refusal reason → text; a reason without text is a type error.

**Behaviour**

- `/r/CODE`: remembered room → connect directly; otherwise `POST /api/join`. `ended` or `not-a-member` on a remembered room → forget it and join once. 401 → a Sign in button that returns here.
- Starting a room opens it by ID. The first view gives the code: the address becomes `/r/CODE` and the room is remembered.
- A page cannot see why a connection was refused. When one fails before opening, ask `GET /api/me`: 401 means signed out, anything else is tried again after `reconnectDelay`.
- The first connection after opening the page is `deliberate=1`; automatic ones are not.
- Unanswered actions are repeated with the same command after reconnecting, if `welcome.who` is the same person. Otherwise, or on `sessionOver` or `room-ended`, drop them.
- A lookup without an answer for 15 seconds fails on the page. Results of a lookup this page did not ask for are ignored.
- On `visibilitychange` to visible and on `online`, `wake()` reconnects at once, or checks an open connection with a keep-alive.
- Room page: code, **Copy link** (with the link shown as text if copying is refused), speaker offline notice, current song, waiting songs with who added them, link field, the found song with Add, and End room with a confirmation for the owner. Buttons follow `view.actions`; a button is disabled while its action is unanswered. When paused after failures: "Playback paused after three failed songs. The owner can end this room and start a new one."
- Home: sign in or out, room code field, pairing code field if nothing is paired, Start room if paired. Before signing out it tells the other tabs, which close their connections and drop actions and remembered rooms.

- [ ] Tests with happy-dom, stand-in `fetch` and sockets: the journey sign in → open `/r/CODE` → join → paste → add → see it waiting, with another person's name beside their song; two quick clicks on Add send one action; a reconnect repeats an unanswered add once with the same command; a different person after expiry repeats nothing; ending the room shows that it ended and never sends `end-room` again; a refused connection with an expired session shows Sign in, one with a valid session is tried again; signing out in one tab closes the other; `wake()` skips the waiting time; a title containing `<img onerror>` is shown as text.
- [ ] Root script `build:web`. Report the compressed size of the page's script in the pull request.
- [ ] Commit `feat: add plain home and room pages`.

### Task 11: The first song on the real address

**Needs the Product Owner:** agreement to deploy, two typed secrets, a second person or phone, the speaker.

- [ ] Scripts: `dev` (build pages, then `wrangler dev` on port 8787) and `deploy:cloud` (`pnpm check`, build pages, `wrangler deploy`). `.dev.vars` holds `PUBLIC_URL=http://localhost:8787` and local secrets, and stays ignored.
- [ ] Run the whole journey locally with the real player first.
- [ ] Before the first deploy, `wrangler whoami` must show the account in `wrangler.jsonc`. Ask the Product Owner to deploy or agree to it. They type `wrangler secret put GOOGLE_CLIENT_SECRET`; `SESSION_KEY` is 32 random bytes piped in without being shown.
- [ ] By hand, recorded with date and result in `docs/checks/<date>-first-song.md`: an unblocked office computer opens the page; sign-in there with a work and a personal account; pair; start; Copy link through chat; a phone on mobile data joins; paste and add; hear it; a second song follows, with the silence between them measured; restart the player between songs; end the room during a song and hear it stop; sign out in one of two tabs.
- [ ] Update the README status and add how to run the player. Commit `docs: record the first song`.

### Task 12: Early usage check

**Interfaces — Produces:** `apps/cloud/probe/run-probe.ts`, run by hand. Wrangler environment `probe`, Worker `music-queue-probe`, its own objects and a throwaway `SESSION_KEY` kept only in the scratch environment of the run. The script signs its own sessions with that key, so scripted guests cannot exist in the real app.

**The run:** a stand-in player and 20 guests for 30 minutes at one tenth of the party: 5 songs added by people, each after one link lookup, songs ending after 4 minutes, each guest opening the page every 5 minutes, one player reconnect. Then 50 guests for 5 minutes. The event compared between 20 and 50 guests is adding a song while all of them have the page open. Measure one first opening and one repeated opening per guest separately.

- [ ] Test the script's schedule with a fake clock: 5 adds, 120 openings of which 20 are first ones, 1 reconnect. The probe also counts what it sends itself.
- [ ] With the Product Owner's agreement, deploy the probe, run it, wait until Cloudflare's figures stop changing, and read them per Worker from the GraphQL API: `workersInvocationsAdaptive`, `durableObjectsInvocationsAdaptiveGroups`, `durableObjectsPeriodicGroups`. Find the exact field names by introspection. Compare its message counts with the script's.
- [ ] Record in `docs/checks/<date>-early-usage.md`, against each line of the budget in design section 9: measured, scaled to five hours (20 first openings, 1,180 repeated, 50 lookups and adds, 75 songs, and 5 reconnects, not ten times the measured one), and the result if every opening were a first one. Name rows written including alarms, processor time per event at 20 and 50 guests, and what is not covered: votes, search, log pages, auto picks.
- [ ] Delete the probe Worker and confirm that it is gone. If any scaled line exceeds its budget, stop and bring the numbers to the Product Owner before round 2.
- [ ] Commit `docs: record the early usage check`.

---

## Accepted weaknesses of this plan

| ID | What happens | Accepted by |
|---|---|---|
| RP1 | Cloudflare stops a room's object in the same moment as the speaker loses its connection, while a song is starting. The room may then count that one song as failed and go on. It needs two rare faults within the same minute, and the room recovers by itself. | Architect |

## Finishing

- One fresh review of the whole branch, then a pull request to `dev`. The Product Owner merges.
- The pull request lists the named tests per task, the reason for each dependency, both hand checks, deviations and open risks.

## Where each requirement is covered

| Specification | Task |
|---|---|
| 1 done when | 11, 12 |
| 2 scope | 5, 6, 10; auto picks answered with nothing: 7 |
| 4 named steps, saving, order, lost disconnects | 1, 3, 6 |
| 5 people, players | 4, 5, 7 |
| 6 pages, player connections | 5, 6, 7, 10 |
| 7 songs, sound, profile, commands, failures | 7, 8, 9 |
| 8 address, secrets, deploying | 3, 11 |
| 9 checks | 1 to 10 automated, 11 by hand, 12 usage |
