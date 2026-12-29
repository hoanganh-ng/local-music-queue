# Use Cases and Ports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run an entire shared-speaker party through tested application actions with replaceable in-memory boundaries.

**Architecture:** Use the existing Room and Registry as the authorities. Serialize work per authority, commit locally and deliver effects afterwards. Treat communication between the two as separate recoverable operations.

**Tech Stack:** Node.js 24, pnpm 11.4.0, strict TypeScript, Vitest, Biome and dependency-cruiser.

**Spec:** [Sprint specification and acceptance](2026-12-29-use-cases-and-ports.md) and [approved room design](../specs/2026-12-28-shared-speaker-room-design.md). Read both. Follow [AGENTS.md](../../../AGENTS.md) and its reading list.

## Global Constraints

- Draft for [#45](https://github.com/hoanganh-ng/local-music-queue/issues/45). Begin only after the sprint and proposed defaults are approved and the plan is on dev. The Builder chooses implementation details within the approved boundaries.
- Use [architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) directly. No changes to those rules or existing product behaviour are authorized here.
- Keep the steps below in one sprint because membership, playback, voting and timed work all share the same room event order. Each task ends with independently testable behaviour.
- Keep the examples as starting points for tests. The named functions show the domain-facing part of the action. Pass ports into the outer use case. Never export an unchecked operation to pages or player adapters. Avoid adding forwarding layers solely to match an example.
- For each additional case in a checkbox, add one failing assertion, rerun the named test, make the smallest change and rerun before the next case. Keep the full suite green between commits. If an existing rule blocks a case, use the escalation path in specification section 5.

---

## Starting checkpoint

- [ ] Check the approval record in `gh issue view 45 --comments`. Confirm the intended base with `git fetch origin dev` and `git status --short`. Preserve any unrelated work.
- [ ] From a clean checkout run `git switch -c feature/use-cases origin/dev`, then `pnpm install --frozen-lockfile` and `pnpm check`. At a10d58f the baseline was 187 passing tests in 19 files. Record any change before starting.
- [ ] Read the [domain plan](2026-12-28-playback-check-and-domain-core.md) Tasks 9–10 and final review changes. Inspect [Room](../../../packages/core/src/domain/room.ts) and [Registry](../../../packages/core/src/domain/registry.ts) before copying a call.

## Port contracts and test doubles

These are suggested TypeScript boundaries for the Builder. Introduce each at its first use. Keep the port definitions independent of use cases. Import domain types from their defining modules. All times are epoch milliseconds. Bind a room store to one room ID and a Registry store to the service. Test doubles keep committed snapshots separate from working objects.

```ts
// entropy.ts
export type Entropy = { bytes(): Uint8Array }
// registry-store.ts and room-store.ts use this operation shape with their own state.
// The callback is synchronous. Reject the promise on failed persistence.
export type Store<S> = {
  change<R>(apply: (current: S) => {next: S, reply: R}): Promise<R>
}
// connections.ts
export type Connections = {
  active(room: RoomId, binding: string): boolean
  remaining(room: RoomId, person: PersonId): number
  online(owner: PersonId): boolean
}
// delivery.ts
export type Delivery<Message> = {
  send(target: string, message: Message): Promise<void>
}
// lookups.ts
export type Lookup = {
  id: string
  room: RoomId
  recipient: string
  binding: string
  due: EpochMs
}
// activity.ts
export type Activity = {
  read(room: RoomId, before: number | null, limit: number):
    Promise<readonly {cursor: number, event: RoomEvent}[]>
}
```

- Registry state carries RegistrySnapshot and any pending lifecycle operation with room ID, owner, generation and phase. Keep private retry data out of public responses. Clock and fresh ID sources are injected functions such as `() => EpochMs` and `() => PlayId`.
- Room state for a change includes RoomSnapshot, current binding, pending work, replay data and wake time. Stage log appends separately in the same local commit. Do not read existing log entries to append. Add only fields required by the current task.
- For each memory store clone the last committed value with roundTrip before invoking apply. Support a one-shot failure before replacing committed state. Capture read, write, append and send counts. Simulate unload by constructing fresh use cases and restoring only saved records and live connection context.
- For delivery use a typed union of room updates, private replies and player commands. The target comes from trusted connection context. Include the play ID for playback and a request ID for lookup. Keep transport serialization, auth verification, URL parsing, real storage and timers out of this sprint.

### Transaction sequence for Task 6

Use the following model for the observable ordering. Keep each domain mutation inside the synchronous callback. The closure intent is a committed effect handled by Task 5. The outgoing list contains no secrets intended for another target.

```ts
export async function commitThenSend<S, R, M>(
  store: Store<S>,
  delivery: Delivery<M>,
  change: (state: S) => {
    next: S
    reply: R
    outgoing: readonly {target: string, message: M}[]
  },
) {
  const result = await store.change(state => {
    const {next, reply, outgoing} = change(state)
    return {next, reply: {reply, outgoing}}
  })
  for (const item of result.outgoing) await delivery.send(item.target, item.message)
  return result.reply
}
```

Within change, restore Room, sample now, tick and short-circuit on end. Expire pending work. Check source, replay and membership before noting activity. Apply the permission-checked action, then advance and consider a pick. Assemble snapshot, ordered events, wake time and targeted effects. Compare persisted values independently of event count. Suppress unchanged writes. If a send rejects after commit, mark delivery uncertain and resynchronize from the saved view or command identity. Never use a failed delivery as evidence that saving failed.

### Scenario observations for Task 17

Define the following driver in test/usecases/party.ts. Each method checks a public response or captured effect and only then returns the phase in the table. Use two guests and the same owner and speaker throughout.

```ts
export type Party = Record<
  "pair" | "open" | "joinGuests" | "selectSongs" | "confirmStart" |
  "vote" | "disconnect" | "restart" | "acceptMix" | "end",
  () => Promise<string>
> & {reload(): Promise<void>}
```

|Method|Actions and required observation|Phase|
|---|---|---|
|pair|Offer and claim a code, then route the idle player to wait|paired|
|open|Start twice and compare returned room IDs|open|
|joinGuests|Join twice for one guest and once for the other, inspect two guest arrival events|joined|
|selectSongs|Search and select A and B, see one play command for A and B waiting|queued|
|confirmStart|Acknowledge A and verify playing status and no mix request while B waits|playing|
|vote|Open a vote and cast Keep from the second guest, advance 30 seconds, assert A is kept|voting|
|disconnect|Lose the speaker, observe offline status with B still waiting|offline|
|restart|Return without a play, confirm A at its saved position, verify no second start log|resumed|
|acceptMix|End A, start B, answer the outstanding mix with C before its deadline, end B and observe C start automatically|automatic|
|end|End as owner, verify stop, missing room, released code, empty pending work and unchanged second room|closed|

### Shared fixtures for the task examples

Use Vitest test and expect. Reuse T0, aSong and roundTrip from [builders.ts](../../../packages/core/test/domain/builders.ts). Import the domain factories from ids.ts, parseCode from code.ts and Room from room.ts. The initial room and playing fixtures seed narrow tests only. The whole-party test builds state through application actions.

```ts
const owner = personId("owner")
const guest = {id:personId("guest"),name:"Guest",picture:null}
const rid = roomId("room")
function fixtureCode(text: string) {
  const value = parseCode(text,text.length)
  if (!value) throw new Error("invalid fixture")
  return value
}
const code = fixtureCode("ABCDEF")
function fresh() {
  const room = Room.open({id:rid,ownerId:owner,code,now:T0})
  room.arrive({id:owner,name:"Owner",picture:null},T0)
  return room
}
function playing() {
  const room = fresh()
  room.addSong({entryId:entryId("e"),by:owner,song:aSong("one")})
  room.startNext(playId("p"),T0)
  room.reportStarted(playId("p"),T0)
  return room
}
```

## File map and dependencies

Each row owns the listed production actions, ports and test doubles. The task supplies its matching test path. When a task extends the shared event sequence, include the affected earlier files in its commit after reviewing git diff. Prefix all paths here with `packages/core/`.

|Task|Responsibility|Files|
|---|---|---|
|1|Issue and renew a pairing code|`src/usecases/offer-pairing-code.ts`, `src/ports/entropy.ts`|
|2|Claim a code and persist wrong attempts|`src/usecases/pair-player.ts`, `src/usecases/find-room.ts`, `src/ports/registry-store.ts`, `test/usecases/memory-registry.ts`|
|3|Start once and reconcile a failed start|`src/usecases/start-room.ts`, `src/usecases/reconcile-start.ts`, `src/ports/room-store.ts`, `test/usecases/memory-rooms.ts`|
|4|Route a player and invalidate obsolete connections|`src/usecases/route-player.ts`, `src/ports/connections.ts`, `test/usecases/memory-connections.ts`|
|5|End a room and revoke a pairing safely|`src/usecases/end-room.ts`, `src/usecases/replace-player.ts`, `src/usecases/unpair-player.ts`, `src/usecases/finish-closure.ts`|
|6|Run one room event and schedule its next deadline|`src/usecases/run-room-event.ts`, `src/usecases/next-wake.ts`, `src/ports/delivery.ts`, `test/usecases/memory-delivery.ts`|
|7|Join and restore membership across devices|`src/usecases/join-room.ts`, `src/usecases/reconnect-member.ts`, `src/usecases/leave-room.ts`|
|8|Project safe views and page through activity|`src/usecases/room-view.ts`, `src/usecases/screen-view.ts`, `src/usecases/read-activity.ts`, `src/ports/activity.ts`, `test/usecases/memory-activity.ts`|
|9|Dispatch a private search or link lookup|`src/usecases/search-songs.ts`, `src/usecases/resolve-link.ts`, `src/ports/lookups.ts`, `test/usecases/memory-lookups.ts`, `src/domain/limits.ts`|
|10|Resolve, fail or expire a lookup once|`src/usecases/receive-lookup.ts`, `src/usecases/expire-lookups.ts`|
|11|Add a trusted selection and advance once|`src/usecases/add-song.ts`, `src/usecases/start-next.ts`|
|12|Remove and reorder waiting entries|`src/usecases/remove-song.ts`, `src/usecases/move-song.ts`|
|13|Reconcile player reports, loss and restart|`src/usecases/report-started.ts`, `src/usecases/report-position.ts`, `src/usecases/report-ended.ts`, `src/usecases/report-failed.ts`, `src/usecases/player-lost.ts`, `src/usecases/player-returned.ts`|
|14|Protect owner playback commands|`src/usecases/skip-song.ts`, `src/usecases/pause-room.ts`, `src/usecases/resume-room.ts`, `src/usecases/set-volume.ts`|
|15|Open, change and settle a vote|`src/usecases/open-vote.ts`, `src/usecases/cast-vote.ts`|
|16|Request and settle an automatic pick|`src/usecases/switch-auto-queue.ts`, `src/usecases/request-pick.ts`, `src/usecases/receive-pick.ts`|
|17|Replay a party through public actions|`test/usecases/party.ts`|

## Builder checklist

### Task 1. Issue and renew a pairing code

**Coverage** A1

**Consumes** Registry.offerPairingCode, makeCode, injected random bytes

**Produces** `export function offerPairingCode(registry: Registry, player: PlayerId, now: EpochMs, bytes: () => Uint8Array)` with the return shape shown below.

- Create `packages/core/src/usecases/offer-pairing-code.ts`
- Create `packages/core/src/ports/entropy.ts`
- Test `packages/core/test/usecases/offer-pairing-code.test.ts`
- Create `packages/core/test/usecases/fixtures.ts` using the shared fixture block. Export only the fixtures in use.

- [ ] Write the first failing example in the test file.

```ts
test("issue and renew a pairing code", () => {
  const registry = Registry.empty()
  const offer = offerPairingCode(registry, playerId("p"), T0, () => new Uint8Array(16))
  expect(offer).toMatchObject({ok:true, expiresAt:T0 + PAIRING_CODE_LIFETIME_MS})
})
```

- [ ] Run `pnpm test packages/core/test/usecases/offer-pairing-code.test.ts`. Expect a missing export on first run or a failed assertion for issue and renew a pairing code. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function offerPairingCode(registry: Registry, player: PlayerId, now: EpochMs, bytes: () => Uint8Array) {
  const code = makeCode(bytes(), PAIRING_CODE_LENGTH)
  if (!code) return refuse("retry-random")
  const result = registry.offerPairingCode(player, code, now)
  return result.ok ? {...result, code} : result
}
```

- [ ] Run `pnpm test packages/core/test/usecases/offer-pairing-code.test.ts` again. Expect the example to pass.
- [ ] Feed rejected bytes, then a collision with a different player, then fresh bytes. Bound retries in the caller and return unavailable on exhaustion without saving.
- [ ] Restore the committed Registry. Renew an expired offer and prove the previous code cannot claim it. Reject an already paired player. Return the code only to the requesting player.
- [ ] Run `pnpm test packages/core/test/usecases/offer-pairing-code.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/offer-pairing-code.ts packages/core/src/ports/entropy.ts packages/core/test/usecases/offer-pairing-code.test.ts packages/core/test/usecases/fixtures.ts
git commit -m "feat: issue and renew a pairing code"
```

### Task 2. Claim a code and persist wrong attempts

**Coverage** A2 B2

**Consumes** Task 1, Registry.pair, Registry.findRoom, Registry.recordWrongCode

**Produces** `export function pairPlayer(registry: Registry, claim: Parameters<Registry["pair"]>[0])` with the return shape shown below.

- Create `packages/core/src/usecases/pair-player.ts`
- Create `packages/core/src/usecases/find-room.ts`
- Create `packages/core/src/ports/registry-store.ts`
- Create `packages/core/test/usecases/memory-registry.ts`
- Test `packages/core/test/usecases/pair-player.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("claim a code and persist wrong attempts", () => {
  const registry = Registry.empty()
  const code = fixtureCode("ABCDEFGH")
  const key = attemptKey("opaque")
  for (let i=0; i<MAX_WRONG_PAIRING_CODES; i++) {
    expect(pairPlayer(registry, {code, by:owner, attemptKey:key, replace:false, now:T0})).toEqual({ok:false,reason:"wrong-code"})
  }
  expect(pairPlayer(Registry.restore(roundTrip(registry.toSnapshot())), {code, by:owner, attemptKey:key, replace:false, now:T0})).toEqual({ok:false,reason:"too-many-attempts"})
})
```

- [ ] Run `pnpm test packages/core/test/usecases/pair-player.test.ts`. Expect a missing export on first run or a failed assertion for claim a code and persist wrong attempts. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function pairPlayer(registry: Registry, claim: Parameters<Registry["pair"]>[0]) {
  const result = registry.pair(claim)
  if (!result.ok && result.reason === "wrong-code")
    registry.recordWrongCode("pairing", claim.attemptKey, claim.now)
  return result
}
```

- [ ] Run `pnpm test packages/core/test/usecases/pair-player.test.ts` again. Expect the example to pass.
- [ ] Serialize Registry reads and writes. Persist changed snapshots before releasing any reply. Supply replace=false from the ordinary claim path. Claim a valid code twice and assert only the first succeeds.
- [ ] For find-room consume code, attempt key and now. Call findRoom and recordWrongCode("room", key, now) only on no-such-room. Verify separate counters, expiry, blocked attempts without additional writes and no stored raw guest identity.
- [ ] Use a second key and verify a successful join lookup still works. Exercise a failed save, reload and verify no claim or success escaped.
- [ ] Run `pnpm test packages/core/test/usecases/pair-player.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/pair-player.ts packages/core/src/usecases/find-room.ts packages/core/src/ports/registry-store.ts packages/core/test/usecases/memory-registry.ts packages/core/test/usecases/pair-player.test.ts
git commit -m "feat: claim a code and persist wrong attempts"
```

### Task 3. Start once and reconcile a failed start

**Coverage** B1 H4

**Consumes** Tasks 1–2, Registry.startRoom and closeRoom, Room.open and arrive

**Produces** `export function startRoom(registry: Registry, request: OpenRoom, online: boolean)` with the return shape shown below.

- Create `packages/core/src/usecases/start-room.ts`
- Create `packages/core/src/usecases/reconcile-start.ts`
- Create `packages/core/src/ports/room-store.ts`
- Create `packages/core/test/usecases/memory-rooms.ts`
- Test `packages/core/test/usecases/start-room.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("start once and reconcile a failed start", () => {
  const registry = Registry.empty()
  expect(startRoom(registry, {id:rid, ownerId:owner, code}, true)).toEqual({ok:false,reason:"no-player"})
  expect(registry.toSnapshot().openRooms.rooms).toEqual([])
})
```

- [ ] Run `pnpm test packages/core/test/usecases/start-room.test.ts`. Expect a missing export on first run or a failed assertion for start once and reconcile a failed start. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function startRoom(registry: Registry, request: OpenRoom, online: boolean) {
  return registry.startRoom(request, online)
}
```

- [ ] Run `pnpm test packages/core/test/usecases/start-room.test.ts` again. Expect the example to pass.
- [ ] Pair the owner. Ask twice with different candidate IDs and assert the same room is returned. Race two owners at 19 occupied slots using a barrier before the Registry operation. Assert one new room and one service-full.
- [ ] Persist a pending start keyed by room ID alongside the Registry reservation. Hide pending rooms from join and route. Create Room.open with ownerId, id, code and now, call arrive for the owner and save the initial join and wake time. Publish only after confirming initialization.
- [ ] Inject a fault before creation and another after creation before acknowledgement. On restore inspect the exact room ID. Release a confirmed failed reservation with closeRoom or finalize a successful one. Retry cleanup twice after a newer start and verify the new room survives.
- [ ] Test offline before reservation, code collision retry and loss after initialization. The latter uses the ordinary disconnect path in Task 13.
- [ ] Run `pnpm test packages/core/test/usecases/start-room.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/start-room.ts packages/core/src/usecases/reconcile-start.ts packages/core/src/ports/room-store.ts packages/core/test/usecases/memory-rooms.ts packages/core/test/usecases/start-room.test.ts
git commit -m "feat: start once and reconcile a failed start"
```

### Task 4. Route a player and invalidate obsolete connections

**Coverage** A5

**Consumes** Tasks 2–3, Registry.whereToGo

**Produces** `export function routePlayer(registry: Registry, player: PlayerId)` with the return shape shown below.

- Create `packages/core/src/usecases/route-player.ts`
- Create `packages/core/src/ports/connections.ts`
- Create `packages/core/test/usecases/memory-connections.ts`
- Test `packages/core/test/usecases/route-player.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("route a player and invalidate obsolete connections", () => {
  const registry = Registry.empty()
  expect(routePlayer(registry, playerId("unknown"))).toBe("unpaired")
})
```

- [ ] Run `pnpm test packages/core/test/usecases/route-player.test.ts`. Expect a missing export on first run or a failed assertion for route a player and invalidate obsolete connections. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function routePlayer(registry: Registry, player: PlayerId) {
  return registry.whereToGo(player)
}
```

- [ ] Run `pnpm test packages/core/test/usecases/route-player.test.ts` again. Expect the example to pass.
- [ ] Check wait after pairing, the specific room after publication and wait again after closure. Reconcile pending lifecycle work before exposing a route.
- [ ] Replace a live connection and compare the trusted connection ID on reports and disconnects. Deliver a delayed disconnect from the previous socket and show the current route is unchanged. Keep active room traffic independent of Registry reads.
- [ ] Run `pnpm test packages/core/test/usecases/route-player.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/route-player.ts packages/core/src/ports/connections.ts packages/core/test/usecases/memory-connections.ts packages/core/test/usecases/route-player.test.ts
git commit -m "feat: route a player and invalidate obsolete connections"
```

### Task 5. End a room and revoke a pairing safely

**Coverage** A3 A4 B6 H3

**Consumes** Tasks 2–4, Registry.unpair, Registry.pair and Registry.closeRoom

**Produces** `export function unpairPlayer(registry: Registry, by: PersonId, expected: PlayerId)` with the return shape shown below.

- Create `packages/core/src/usecases/end-room.ts`
- Create `packages/core/src/usecases/replace-player.ts`
- Create `packages/core/src/usecases/unpair-player.ts`
- Create `packages/core/src/usecases/finish-closure.ts`
- Test `packages/core/test/usecases/end-room.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("end a room and revoke a pairing safely", () => {
  const registry = Registry.empty()
  expect(unpairPlayer(registry, owner, playerId("old"))).toEqual({ok:false,reason:"stale-confirmation"})
})
```

- [ ] Run `pnpm test packages/core/test/usecases/end-room.test.ts`. Expect a missing export on first run or a failed assertion for end a room and revoke a pairing safely. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function unpairPlayer(registry: Registry, by: PersonId, expected: PlayerId) {
  const current = registry.toSnapshot().pairings.paired.find(([id]) => id === by)
  if (current?.[1] !== expected) return refuse("stale-confirmation")
  return {ok:true as const, ...registry.unpair(by)}
}
```

- [ ] Run `pnpm test packages/core/test/usecases/end-room.test.ts` again. Expect the example to pass.
- [ ] Bind a trusted confirmation to owner, pairing generation and current room ID or absence. Compare all three inside serialized work before unpair or pair with replace=true. Reject stale confirmation even after re-pairing the same device. An unconfirmed replacement returns has-player and preserves the offer.
- [ ] Require owner authority for manual end. For expiry pass the trusted tick reason. Revoke access to the exact room and fence the old connection before acknowledging replacement. Normal end keeps pairing.
- [ ] Persist a retryable closure intent by room ID. Remove pending requests, live state, log and alarm. Release the Registry place and code, stop a connected player, then clear the intent. Restore between steps, retry twice and verify an offline former player cannot fetch a next track. Test an interrupted cleanup with a newer room for the same owner.
- [ ] Run `pnpm test packages/core/test/usecases/end-room.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/end-room.ts packages/core/src/usecases/replace-player.ts packages/core/src/usecases/unpair-player.ts packages/core/src/usecases/finish-closure.ts packages/core/test/usecases/end-room.test.ts
git commit -m "feat: end a room and revoke a pairing safely"
```

### Task 6. Run one room event and schedule its next deadline

**Coverage** H1 H2 G4

**Consumes** Tasks 3–5, Room.tick, Room.nextWakeAt and Room.noteActivity

**Produces** `export function nextWake(room: Room, pending: readonly EpochMs[]): EpochMs` with the return shape shown below.

- Create `packages/core/src/usecases/run-room-event.ts`
- Create `packages/core/src/usecases/next-wake.ts`
- Create `packages/core/src/ports/delivery.ts`
- Create `packages/core/test/usecases/memory-delivery.ts`
- Test `packages/core/test/usecases/run-room-event.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("run one room event and schedule its next deadline", () => {
  const room = fresh()
  expect(nextWake(room,[T0+10,T0+5])).toBe(T0+5)
  expect(nextWake(room,[])).toBe(room.nextWakeAt)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/run-room-event.test.ts`. Expect a missing export on first run or a failed assertion for run one room event and schedule its next deadline. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function nextWake(room: Room, pending: readonly EpochMs[]): EpochMs {
  return pending.reduce((at, due) => Math.min(at, due), room.nextWakeAt)
}
```

- [ ] Run `pnpm test packages/core/test/usecases/run-room-event.test.ts` again. Expect the example to pass.
- [ ] Use the transaction sequence above. Feed a human action exactly at 12 hours and assert cleanup wins. At 3 hours assert rest precedes wake. Repeating an alarm after reload adds no event.
- [ ] Save once when only lastActivityAt changes, even on a refused member action. No-op background reads write nothing. A failed commit emits nothing. A failed send after commit reloads the saved result without rerunning the action.
- [ ] Persist a per-connection command sequence and last reply for serialized non-idempotent requests. Reject older sequences and mismatched reuse, return the saved outcome on exact replay, keep separate devices independent. Preserve request identity across transport reconnect and reject retired sessions. Verify an earlier duplicate does not extend activity.
- [ ] Run `pnpm test packages/core/test/usecases/run-room-event.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/run-room-event.ts packages/core/src/usecases/next-wake.ts packages/core/src/ports/delivery.ts packages/core/test/usecases/memory-delivery.ts packages/core/test/usecases/run-room-event.test.ts
git commit -m "feat: run one room event and schedule its next deadline"
```

### Task 7. Join and restore membership across devices

**Coverage** B2 B3 B4 B5

**Consumes** Tasks 2, 4, 6, Room.arrive and leave

**Produces** `export function leaveRoom(room: Room, id: PersonId, remaining: number, now: EpochMs): void` with the return shape shown below.

- Create `packages/core/src/usecases/join-room.ts`
- Create `packages/core/src/usecases/reconnect-member.ts`
- Create `packages/core/src/usecases/leave-room.ts`
- Test `packages/core/test/usecases/join-room.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("join and restore membership across devices", () => {
  const room = fresh()
  room.arrive(guest,T0)
  leaveRoom(room,guest.id,1,T0+50)
  expect(room.toSnapshot().members.members.find(member => member.id === guest.id)?.isHere).toBe(true)
  leaveRoom(room,guest.id,0,T0+60)
  expect(room.toSnapshot().members.members.find(member => member.id === guest.id)?.lastSeenAt).toBe(T0+60)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/join-room.test.ts`. Expect a missing export on first run or a failed assertion for join and restore membership across devices. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function leaveRoom(room: Room, id: PersonId, remaining: number, now: EpochMs): void {
  if (remaining === 0) room.leave(id, now)
}
```

- [ ] Run `pnpm test packages/core/test/usecases/join-room.test.ts` again. Expect the example to pass.
- [ ] Normalize QR and typed codes with parseCode and ROOM_CODE_LENGTH. Resolve through Task 2. A missing, ended or just-expired target yields the same public response and a single counted failure. A storage outage is a retryable failure, not a bad guess.
- [ ] Derive profile from verified context. Call arrive for valid entry and emit joined once. Connect two tabs, refresh profile and drop one tab twice. Count remaining authenticated connections using the connection port.
- [ ] Restore a full view after passive reconnect without noteActivity. Contrast with a deliberate return. A nonmember reconnect cannot bypass the code check. A passive reconnect after expiry cannot recreate the room.
- [ ] Run `pnpm test packages/core/test/usecases/join-room.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/join-room.ts packages/core/src/usecases/reconnect-member.ts packages/core/src/usecases/leave-room.ts packages/core/test/usecases/join-room.test.ts
git commit -m "feat: join and restore membership across devices"
```

### Task 8. Project safe views and page through activity

**Coverage** G1 G2 G3 G4

**Consumes** Tasks 6–7, RoomSnapshot, SkipVote.restore, RoomEvent

**Produces** `export function screenView(s: RoomSnapshot)` with the return shape shown below.

- Create `packages/core/src/usecases/room-view.ts`
- Create `packages/core/src/usecases/screen-view.ts`
- Create `packages/core/src/usecases/read-activity.ts`
- Create `packages/core/src/ports/activity.ts`
- Create `packages/core/test/usecases/memory-activity.ts`
- Test `packages/core/test/usecases/room-view.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("project safe views and page through activity", () => {
  const room = fresh()
  room.arrive(guest,T0)
  expect(screenView(room.toSnapshot())).toEqual({code,current:null,next:[],vote:null})
  expect(JSON.stringify(screenView(room.toSnapshot()))).not.toContain(guest.id)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/room-view.test.ts`. Expect a missing export on first run or a failed assertion for project safe views and page through activity. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function screenView(s: RoomSnapshot) {
  const vote = s.voting.current
  return {
    code:s.code,
    current:s.playback.current?.entry.song ?? null,
    next:s.playback.queue.entries.slice(0,3).map(e => e.song),
    vote:vote ? {closesAt:vote.closesAt, totals:SkipVote.restore(vote).totals} : null
  }
}
```

- [ ] Run `pnpm test packages/core/test/usecases/room-view.test.ts` again. Expect the example to pass.
- [ ] Use explicit member fields for play ID, song, starting or playing state, pause, position anchor, queue entry IDs, display names, auto labels, settings, speaker status, actions and vote totals. Derive permissions per recipient. Never broadcast the owner view to guests.
- [ ] Seed a vote with distinct secret identities. Check both views and every outgoing message for ballots, private results and connection data. Reject mutations from a screen. Verify a second room receives nothing.
- [ ] Append 501 entries with ordered cursors. Retain 2 through 501. Read 501 through 452, append one, then read 451 through 402 using an exclusive cursor. Count zero log reads on a volume change. Deliver only committed visible changes.
- [ ] Run `pnpm test packages/core/test/usecases/room-view.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/room-view.ts packages/core/src/usecases/screen-view.ts packages/core/src/usecases/read-activity.ts packages/core/src/ports/activity.ts packages/core/test/usecases/memory-activity.ts packages/core/test/usecases/room-view.test.ts
git commit -m "feat: project safe views and page through activity"
```

### Task 9. Dispatch a private search or link lookup

**Coverage** C1 C2

**Consumes** Tasks 6–7, Room.roleOf, isAllowed, VideoId

**Produces** `export function searchAllowed(times: readonly EpochMs[], now: EpochMs): boolean` with the return shape shown below.

- Create `packages/core/src/usecases/search-songs.ts`
- Create `packages/core/src/usecases/resolve-link.ts`
- Create `packages/core/src/ports/lookups.ts`
- Create `packages/core/test/usecases/memory-lookups.ts`
- Modify `packages/core/src/domain/limits.ts`
- Test `packages/core/test/usecases/search-songs.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("dispatch a private search or link lookup", () => {
  const times = Array.from({length:10},()=>T0)
  expect(searchAllowed(times,T0+59_999)).toBe(false)
  expect(searchAllowed(times,T0+60_000)).toBe(true)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/search-songs.test.ts`. Expect a missing export on first run or a failed assertion for dispatch a private search or link lookup. Confirm the failure is for this behaviour.
- [ ] Add the three approved constants in the limits file as specified below.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function searchAllowed(times: readonly EpochMs[], now: EpochMs): boolean {
  return times.filter(t => t > now - SEARCH_WINDOW_MS).length < SEARCH_LIMIT
}
```

- [ ] Run `pnpm test packages/core/test/usecases/search-songs.test.ts` again. Expect the example to pass.
- [ ] Check SEARCH_WINDOW_MS = 60_000, SEARCH_LIMIT = 10 and LOOKUP_TIMEOUT_MS = 15_000 in domain/limits.ts. Check permission and player online before charging a slot. Share timestamps across tabs and both lookup kinds for the guest in this room. Prune expired timestamps.
- [ ] Use an input union of text or validated VideoId. Document adapter fixtures for www.youtube.com/watch?v=dQw4w9WgXcQ, music.youtube.com/watch?v=dQw4w9WgXcQ&list=x, playlist-only and look-alike hosts. Only a single validated ID reaches the player for a link. Use synthetic metadata and no network.
- [ ] Persist request identity, origin, player binding and expiry, then dispatch and release the room. Check an offline player, an outsider, two tabs sharing quota, a different guest and a blocked request leaving the window unchanged.
- [ ] Run `pnpm test packages/core/test/usecases/search-songs.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/search-songs.ts packages/core/src/usecases/resolve-link.ts packages/core/src/ports/lookups.ts packages/core/test/usecases/memory-lookups.ts packages/core/src/domain/limits.ts packages/core/test/usecases/search-songs.test.ts
git commit -m "feat: dispatch a private search or link lookup"
```

### Task 10. Resolve, fail or expire a lookup once

**Coverage** C3 C4

**Consumes** Tasks 6, 9, Lookup defined in the port map

**Produces** `export function matchesLookup(q: Lookup, id: string, room: RoomId, binding: string, now: EpochMs): boolean` with the return shape shown below.

- Create `packages/core/src/usecases/receive-lookup.ts`
- Create `packages/core/src/usecases/expire-lookups.ts`
- Test `packages/core/test/usecases/receive-lookup.test.ts`
- Use `packages/core/src/ports/lookups.ts` for the shared Lookup type.

- [ ] Write the first failing example in the test file.

```ts
test("resolve, fail or expire a lookup once", () => {
  const request = {id:"x", room:rid, recipient:"tab", binding:"b", due:T0+15_000}
  expect(matchesLookup(request,"x",rid,"b",T0+14_999)).toBe(true)
  expect(matchesLookup(request,"x",rid,"b",T0+15_000)).toBe(false)
  expect(matchesLookup(request,"x",rid,"old",T0)).toBe(false)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/receive-lookup.test.ts`. Expect a missing export on first run or a failed assertion for resolve, fail or expire a lookup once. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function matchesLookup(q: Lookup, id: string, room: RoomId, binding: string, now: EpochMs): boolean {
  return q.id === id && q.room === room && q.binding === binding && now < q.due
}
```

- [ ] Run `pnpm test packages/core/test/usecases/receive-lookup.test.ts` again. Expect the example to pass.
- [ ] Start two requests, discard process memory, complete in reverse order. Verify each response reaches only its original authorized recipient. Store trusted choices scoped to the request and member. Never enqueue on a link response.
- [ ] Remove matched work on success or failure. Resolve expired work before processing a reply. Recompute the alarm from remaining work. Replay success, player failure and the timeout alarm in different orders. Assert one private terminal reply and no log entry.
- [ ] Discard selections when the requesting session ends permanently or the room closes. Keep only choices for the active result set per request surface. Refuse stale selections explicitly.
- [ ] Run `pnpm test packages/core/test/usecases/receive-lookup.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/receive-lookup.ts packages/core/src/usecases/expire-lookups.ts packages/core/test/usecases/receive-lookup.test.ts packages/core/src/ports/lookups.ts
git commit -m "feat: resolve, fail or expire a lookup once"
```

### Task 11. Add a trusted selection and advance once

**Coverage** C5 D1

**Consumes** Tasks 6, 10, toSong, Room.addSong and startNext

**Produces** `export function addSong(room: Room, by: PersonId, id: EntryId, trusted: FoundVideo)` with the return shape shown below.

- Create `packages/core/src/usecases/add-song.ts`
- Create `packages/core/src/usecases/start-next.ts`
- Test `packages/core/test/usecases/add-song.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("add a trusted selection and advance once", () => {
  const room = fresh()
  room.arrive(guest,T0)
  const video = {...aSong("one"),isLive:false}
  expect(addSong(room,guest.id,entryId("e"),video).ok).toBe(true)
  expect(room.startNext(playId("p"),T0)?.entry.song).toEqual(aSong("one"))
  expect(room.startNext(playId("q"),T0)).toBeNull()
  expect(room.toSnapshot().playback.queue.entries).toHaveLength(0)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/add-song.test.ts`. Expect a missing export on first run or a failed assertion for add a trusted selection and advance once. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function addSong(room: Room, by: PersonId, id: EntryId, trusted: FoundVideo) {
  const song = toSong(trusted)
  if (!song.ok) return song
  return room.addSong({entryId:id,by,song:song.song})
}
```

- [ ] Run `pnpm test packages/core/test/usecases/add-song.test.ts` again. Expect the example to pass.
- [ ] Authorize add-song and resolve the selected ID against Task 10 records. Reject foreign, missing, live and forged selections. Generate a new entry ID only for a new intent. Test five waiting plus a current song and reject the sixth waiting song.
- [ ] Race two adds of the same video while another play is current. Only one may wait. Replay the very first add after it has started. Verify no second entry or play command. Distinguish a fresh intentional request.
- [ ] At the end of each eligible room event call startNext with a fresh play ID. For a returned snapshot commit before sending play with ID, validated video ID, volume, pause state and position. Check no command while offline, paused or already playing.
- [ ] Run `pnpm test packages/core/test/usecases/add-song.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/add-song.ts packages/core/src/usecases/start-next.ts packages/core/test/usecases/add-song.test.ts
git commit -m "feat: add a trusted selection and advance once"
```

### Task 12. Remove and reorder waiting entries

**Coverage** C6 C7

**Consumes** Tasks 6, 11, mayRemove and isAllowed

**Produces** `export function removeSong(room: Room, by: PersonId, id: EntryId)` with the return shape shown below.

- Create `packages/core/src/usecases/remove-song.ts`
- Create `packages/core/src/usecases/move-song.ts`
- Test `packages/core/test/usecases/remove-song.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("remove and reorder waiting entries", () => {
  const room = fresh()
  room.arrive(guest,T0)
  room.addSong({entryId:entryId("w"),song:aSong("one"),by:owner})
  expect(removeSong(room,guest.id,entryId("w"))).toEqual({ok:false,reason:"forbidden"})
  expect(room.findWaiting(entryId("w"))?.addedBy).toBe(owner)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/remove-song.test.ts`. Expect a missing export on first run or a failed assertion for remove and reorder waiting entries. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function removeSong(room: Room, by: PersonId, id: EntryId) {
  const role = room.roleOf(by)
  const entry = room.findWaiting(id)
  if (!role) return refuse("forbidden")
  if (!entry) return refuse("not-waiting")
  if (!mayRemove(role,by,entry)) return refuse("forbidden")
  return room.removeSong(id,by)
}
```

- [ ] Run `pnpm test packages/core/test/usecases/remove-song.test.ts` again. Expect the example to pass.
- [ ] Test own removal, owner removal and guest removal of an auto pick. Reuse the ID after it becomes current and expect not-waiting.
- [ ] For move require isAllowed(role,"move-song") and a validated integer destination. Call room.moveSong(id,index,by). Check owner order after reload, guest refusal, missing targets and auto-pick refusal. Suppress an identical move before requesting a log event.
- [ ] Run `pnpm test packages/core/test/usecases/remove-song.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/remove-song.ts packages/core/src/usecases/move-song.ts packages/core/test/usecases/remove-song.test.ts
git commit -m "feat: remove and reorder waiting entries"
```

### Task 13. Reconcile player reports, loss and restart

**Coverage** D2 D3 D4 D5 D10 D11

**Consumes** Tasks 4, 6, 11, Room.playerReturned and reportEnded

**Produces** `export function reconnectPlayer(room: Room, ended: PlayId | null, continuing: PlayId | null, now: EpochMs)` with the return shape shown below.

- Create `packages/core/src/usecases/report-started.ts`
- Create `packages/core/src/usecases/report-position.ts`
- Create `packages/core/src/usecases/report-ended.ts`
- Create `packages/core/src/usecases/report-failed.ts`
- Create `packages/core/src/usecases/player-lost.ts`
- Create `packages/core/src/usecases/player-returned.ts`
- Test `packages/core/test/usecases/report-started.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("reconcile player reports, loss and restart", () => {
  const room = playing()
  room.playerLost(T0+20_000)
  reconnectPlayer(room,null,null,T0+40_000)
  const play = room.toSnapshot().playback.current
  expect(play?.positionSeconds).toBe(20)
  expect(play?.startDeadline).toBe(T0+100_000)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/report-started.test.ts`. Expect a missing export on first run or a failed assertion for reconcile player reports, loss and restart. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function reconnectPlayer(room: Room, ended: PlayId | null, continuing: PlayId | null, now: EpochMs) {
  if (ended !== null) room.reportEnded(ended)
  return room.playerReturned(continuing,now)
}
```

- [ ] Run `pnpm test packages/core/test/usecases/report-started.test.ts` again. Expect the example to pass.
- [ ] Check connection generation and play ID before each report. Call reportStarted(id,now), reportPosition(id,seconds,now), reportEnded(id) or reportFailed(id,safeReason). Ignore obsolete generations and repeat reports. Persist a changed position without creating a public log record. Never schedule position reports.
- [ ] Call playerLost(now) once and stop dispatch. On return validate mutually exclusive ended, continuing and restarted states. Settle offline completion before playerReturned and run advancement once afterwards. Apply a continuing position after return. For restart send the saved play with the same ID and new deadline, preserving pause.
- [ ] Replay a start after restart and check one initial start log. Test loss during startup, late reports from the old connection, the renewed timeout, three consecutive failures and no advancement until resume. Test returns one millisecond before and exactly at the four-hour expiry.
- [ ] Run `pnpm test packages/core/test/usecases/report-started.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/report-started.ts packages/core/src/usecases/report-position.ts packages/core/src/usecases/report-ended.ts packages/core/src/usecases/report-failed.ts packages/core/src/usecases/player-lost.ts packages/core/src/usecases/player-returned.ts packages/core/test/usecases/report-started.test.ts
git commit -m "feat: reconcile player reports, loss and restart"
```

### Task 14. Protect owner playback commands

**Coverage** D6 D7 D8 D9

**Consumes** Tasks 6, 11, 13, isAllowed and Room.pause

**Produces** `export function pauseRoom(room: Room, by: PersonId, seen: PlayId | null, now: EpochMs)` with the return shape shown below.

- Create `packages/core/src/usecases/skip-song.ts`
- Create `packages/core/src/usecases/pause-room.ts`
- Create `packages/core/src/usecases/resume-room.ts`
- Create `packages/core/src/usecases/set-volume.ts`
- Test `packages/core/test/usecases/skip-song.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("protect owner playback commands", () => {
  const room = playing()
  expect(pauseRoom(room,owner,playId("old"),T0)).toEqual({ok:false,reason:"stale-play"})
  expect(pauseRoom(room,owner,playId("p"),T0).ok).toBe(true)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/skip-song.test.ts`. Expect a missing export on first run or a failed assertion for protect owner playback commands. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function pauseRoom(room: Room, by: PersonId, seen: PlayId | null, now: EpochMs) {
  const role = room.roleOf(by)
  if (!role || !isAllowed(role,"control-playback")) return refuse("forbidden")
  if ((room.toSnapshot().playback.current?.id ?? null) !== seen) return refuse("stale-play")
  return room.pause(by,now)
}
```

- [ ] Run `pnpm test packages/core/test/usecases/skip-song.test.ts` again. Expect the example to pass.
- [ ] Verify owner permission on each operation. For skip use skip-directly and room.skip(seen,by). Repeat after a new play starts. For resume compare the observed play including null, then room.resume(by,now). Verify resume after failures starts one waiting song.
- [ ] Use room.setVolume(percent) and test both endpoints, invalid values and guest denial. Send volume only after a changed commit. Bind outgoing player controls to the current play when present.
- [ ] Pause during startup and deliver started before 60 seconds. Assert the play remains paused. With no acknowledgement, exercise the ordinary timeout. Include this obligation in player handoff evidence.
- [ ] Run `pnpm test packages/core/test/usecases/skip-song.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/skip-song.ts packages/core/src/usecases/pause-room.ts packages/core/src/usecases/resume-room.ts packages/core/src/usecases/set-volume.ts packages/core/test/usecases/skip-song.test.ts
git commit -m "feat: protect owner playback commands"
```

### Task 15. Open, change and settle a vote

**Coverage** E1 E2 E3

**Consumes** Tasks 6–8, 11, 13–14, Room.openVote and castVote

**Produces** `export function openVote(room: Room, by: PersonId, seen: PlayId, now: EpochMs)` with the return shape shown below.

- Create `packages/core/src/usecases/open-vote.ts`
- Create `packages/core/src/usecases/cast-vote.ts`
- Test `packages/core/test/usecases/open-vote.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("open, change and settle a vote", () => {
  const room = playing()
  room.arrive(guest,T0)
  room.arrive({...guest,id:personId("ben")},T0)
  expect(openVote(room,owner,playId("p"),T0).ok).toBe(false)
  expect(openVote(room,guest.id,playId("p"),T0).ok).toBe(true)
  expect(room.nextWakeAt).toBe(T0+30_000)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/open-vote.test.ts`. Expect a missing export on first run or a failed assertion for open, change and settle a vote. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function openVote(room: Room, by: PersonId, seen: PlayId, now: EpochMs) {
  const role = room.roleOf(by)
  if (!role || !isAllowed(role,"vote")) return refuse("forbidden")
  return room.openVote(seen,by,now)
}
```

- [ ] Run `pnpm test packages/core/test/usecases/open-vote.test.ts` again. Expect the example to pass.
- [ ] Use the vote permission and room.castVote(seen,by,choice,now) for both first and changed ballots. Test two tabs changing one guest choice. Publish only totals and deadline. Check guest arrival during voting and guest cooldown.
- [ ] Deliver a ballot at the deadline before the alarm. Assert tick settles first. Trigger an early majority, then replay the closing ballot against the new play. Assert one advancement.
- [ ] Cancel with owner skip, failure and natural end separately. Verify old open and cast requests cannot act on the following play. Check a kept play cannot reopen.
- [ ] Run `pnpm test packages/core/test/usecases/open-vote.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/open-vote.ts packages/core/src/usecases/cast-vote.ts packages/core/test/usecases/open-vote.test.ts
git commit -m "feat: open, change and settle a vote"
```

### Task 16. Request and settle an automatic pick

**Coverage** F1 F2 F3 F4 F5

**Consumes** Tasks 6, 9–11, 13, Room.askAutoPick and offerAutoPick

**Produces** `export function requestPick(room: Room, id: EntryId): VideoId | null` with the return shape shown below.

- Create `packages/core/src/usecases/switch-auto-queue.ts`
- Create `packages/core/src/usecases/request-pick.ts`
- Create `packages/core/src/usecases/receive-pick.ts`
- Test `packages/core/test/usecases/switch-auto-queue.test.ts`

- [ ] Write the first failing example in the test file.

```ts
test("request and settle an automatic pick", () => {
  const room = playing()
  const id = entryId("auto")
  expect(requestPick(room,id)).toBe(aSong("one").videoId)
  expect(requestPick(room,entryId("again"))).toBeNull()
  expect(room.toSnapshot().autoQueue.askedPick).toBe(id)
})
```

- [ ] Run `pnpm test packages/core/test/usecases/switch-auto-queue.test.ts`. Expect a missing export on first run or a failed assertion for request and settle an automatic pick. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export function requestPick(room: Room, id: EntryId): VideoId | null {
  return room.wantsAutoPick ? room.askAutoPick(id) : null
}
```

- [ ] Run `pnpm test packages/core/test/usecases/switch-auto-queue.test.ts` again. Expect the example to pass.
- [ ] Check switch-auto-queue before room.switchAutoQueue(enabled,by). After D1 persist the pick ID, player binding and deadline before requesting a mix. Verify no seed, disabled, offline, waiting human song and existing request suppress dispatch.
- [ ] On a timely matching reply call offerAutoPick(id,candidates). Run D1 once if accepted into an idle room. A human add invalidates pending work. Test the same reply after off then on, while disabled and after a person adds. Never displace a current auto song.
- [ ] On failure, expiry or unsuitable candidates remove the external deadline and consume the reply token. Preserve the domain askedPick latch until a successful human add clears it. Test a late response after wake, no retry loop and the three-hour rest boundary. Do not schedule periodic alarms for a failed lookup.
- [ ] Run `pnpm test packages/core/test/usecases/switch-auto-queue.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/src/usecases/switch-auto-queue.ts packages/core/src/usecases/request-pick.ts packages/core/src/usecases/receive-pick.ts packages/core/test/usecases/switch-auto-queue.test.ts
git commit -m "feat: request and settle an automatic pick"
```

### Task 17. Replay a party through public actions

**Coverage** Cross-slice scenario for Tasks 1–16

**Consumes** Tasks 1–16 and the test-only Party driver

**Produces** `export async function runParty(driver: Party): Promise<string[]>` with the return shape shown below.

- Create `packages/core/test/usecases/party.ts`
- Test `packages/core/test/usecases/party.test.ts`
- Create `packages/core/test/usecases/run-party.ts` for the scenario below.

- [ ] Write the first failing example in the test file.

```ts
test("replay a party through public actions", async () => {
  const party = createParty()
  const trace = await runParty(party)
  expect(trace).toEqual(["paired","open","joined","queued","playing","voting","offline","resumed","automatic","closed"])
})
```

- [ ] Run `pnpm test packages/core/test/usecases/party.test.ts`. Expect a missing export on first run or a failed assertion for replay a party through public actions. Confirm the failure is for this behaviour.
- [ ] Add the following first passing example. Connect it to the ports described above as each case requires.

```ts
export async function runParty(driver: Party): Promise<string[]> {
  const trace: string[] = []
  for (const act of [driver.pair, driver.open, driver.joinGuests, driver.selectSongs,
    driver.confirmStart, driver.vote, driver.disconnect, driver.restart,
    driver.acceptMix, driver.end]) {
    trace.push(await act())
    await driver.reload()
  }
  return trace
}
```

- [ ] Construct the test-only party driver in createParty(): Party from the in-memory ports and exported use cases. Use closures so steps retain no live domain object. Each step asserts the observations in the party table above and returns the observed phase. Never return a label on command invocation alone.
- [ ] Run `pnpm test packages/core/test/usecases/party.test.ts` again. Expect the example to pass.
- [ ] Run again with an interrupted start, failed add save, successful retry, duplicate add, dropped delivery and stale vote. Compare final queue, play IDs, totals, commands and deletion evidence. Keep an unrelated second room open throughout.
- [ ] Prepare the task-to-test index, command trace, cost counters and adapter obligations for the draft PR.
- [ ] Run `pnpm test packages/core/test/usecases/party.test.ts` and `pnpm check`. Expect all cases green, no type or layer errors and no style diagnostics.
- [ ] Review the diff and commit only the completed task.

```sh
git add packages/core/test/usecases/party.ts packages/core/test/usecases/party.test.ts packages/core/test/usecases/run-party.ts
git commit -m "test: replay a party through public actions"
```

## Builder handoff

- [ ] Compare `git diff --stat origin/dev...HEAD` with the task list. Confirm only intended changes, no real credentials and no network calls from tests.
- [ ] Run `pnpm check` from the repository root and attach the full output. Report the new passing count and any baseline drift. Include the timed scenario, one failed-save trace, one lost-delivery trace and measured memory-store access counts.
- [ ] Push the implementation branch and open an unmerged draft PR against dev. Reference #45 without auto-closing it. Record the PR and outstanding risks in #45. Leave acceptance and merge to the Architect and Product Owner under the repository contract.
