# Sleeping Rooms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A room that goes quiet, or whose owner plays somewhere else, falls asleep with its link, songs and activity, and its owner wakes it again within 30 days.

**Architecture:** The room decides whether it is asleep and keeps everything in its one record. The Registry keeps the place: open or sleeping, with the same ID and code. Both count the room's **turns**: 1 for a new room, one more each time it falls asleep or is woken. So an odd turn is one open time and an even one is one sleep, and ID and turn together name exactly what someone was shown. Every step between the two, and every confirmation, carries them, so a late one changes nothing.

**Tech Stack:** As today. No new dependency. The player does not change and needs no release.

**Spec:** [Sleeping rooms and hosts](../specs/2027-01-02-sleeping-rooms-design.md): sections 4, 6, 7 and 9, only step 1 of section 8. Its mockup is [sleeping.html](../specs/2026-12-31-page-design/sleeping.html). Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Branch `feature/sleeping-rooms`. One pull request. Nothing is merged or deployed without the Product Owner's yes.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- **No hosts and no requests.** The owner runs every room. Nothing is built for them early, apart from the activity line that says who woke a room.
- Falling asleep: 3 days (`ROOM_INACTIVE_MS`, `PLAYER_AWAY_MS`, unchanged). Gone: `ROOM_KEPT_MS = 2_592_000_000`, 30 days after `lastActivityAt`.
- Neither falling asleep nor waking may end in deleting the room.
- Saved data of the version that is live now is read: a place or room without a turn is in turn 1, which is open. A room that had already saved its ending ends.
- Going back to the version before this one is not supported. A fault after the deploy is fixed forward, as for named speakers.
- **Parts of two versions refuse each other.** A step between Worker, Registry and Room whose meaning changes gets a new name, and the old one goes. During the few seconds in which they differ, a request fails and is tried again, and nothing is ended by mistake. See "While it is being deployed".
- `PLAYER_VERSION` stays 1.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, and commit only the task's files. The file lists name what a task is about. Direct users of what it changes, in every package, the gallery, the probe, schemas, fixtures and tests, belong to the same task, so that `pnpm check` passes after each. The co-author line names the model that wrote the commit.

## Review Focus

- **Wake** is pressed twice, or in two tabs: it is woken once, and the song starts once. (Task 3)
- A dialog stands open while the room falls asleep, or is woken, or sleeps again. Its button does nothing, and the page shows how things are now. (Tasks 2, 3, 5 and 6)
- A room that was open before the deploy, with songs and a paused current song, goes quiet: it sleeps with all of it. (Task 4)
- Someone scans the code on the wall while the room sleeps, for the first time, or after a visit weeks ago. (Tasks 3 and 5)
- A phone loses its connection with an unanswered command, and comes back after the room has slept and been woken: nothing old is sent, and it shows the room with its activity. (Task 5)

## While it is being deployed

| Meets | What happens |
|---|---|
| Old page, new cloud | Its **Start** and its **Unpair** of a speaker with a room are refused, because their form has changed. On a room page, everything works until the room has slept for the first time; from then on its buttons are refused. It says to try again, and works after a reload. A room page that hears that its room sleeps keeps showing what it showed |
| Old Worker or old Registry, new Room | `close`, `isLive` and `letIn` are gone, so the request fails. Nothing ends |
| New Registry, old Room | `sleep`, `wake`, `settle`, `admit` and `end` do not exist there, so the request fails. Nothing ends |
| New Room, old Registry | `sleepPlace` fails. The room is asleep already, keeps its place, and tries again every 30 seconds |
| Old Room, its 3 days run out in those seconds | It would end for good. So this must not happen: see "Before it goes live". An ending that was saved earlier is carried out |

## Files

| File | Is responsible for |
|---|---|
| core `domain/open-rooms.ts` | Places: open and sleeping, one per player, turns, codes |
| core `domain/registry.ts` | Who may start or wake which player's room |
| core `domain/{play,playback,room,room-schedule,limits,room-event}.ts` | What a room keeps while asleep, and how it goes on |
| core `usecases/room-work.ts`, `run-room-event.ts` | The one path for events, now also for a sleeping room |
| core `usecases/sleeping-view.ts` (new) | What the page of a sleeping room shows |
| core `usecases/finish-sleeping.ts` (new) | Freeing the place after the room has saved that it sleeps |
| core `usecases/{sleep-own-room,wake-sleeping-room,settle-turn,end-own-room,admit}.ts` (new; the last three replace `close-own-room`, `is-room-live`, `let-in`) | The steps the Registry asks of a room |
| core `usecases/sleep-place.ts` (new) | The step a room asks of the Registry |
| web `sleeping-room.tsx`, `room-waking.ts` (new) | The page of a sleeping room, and waking from it |
| web `switch-question.ts` (new) | The question before another room goes to sleep, for Home and for that page |

`wake-room.ts` and `wake-registry.ts` are about saved wake-ups, not about this. They keep their names.

---

### Task 1: Places and a room's sleep, in the domain

**Files:** core `domain/{open-rooms,registry,play,playback,room,room-schedule,room-event,limits}.ts`; cloud `registry-record-shape.ts`, `room-event-shape.ts`; their tests.

**Interfaces — Produces:**

```ts
// domain/open-rooms.ts
export type OpenRoom = {
  readonly id: RoomId; readonly code: Code; readonly ownerId: PersonId; readonly playerId: PlayerId;
  readonly turn: number; // odd while open, even while asleep
};
/** A room as it was shown to someone, or as one step found it. */
export type Seen = { readonly id: RoomId; readonly turn: number };
export type OpenRoomsSnapshot = {
  readonly rooms: readonly OpenRoom[];
  readonly sleeping: readonly OpenRoom[]; // these hold no place
};
class OpenRooms {
  open(room): …as today; "code-taken" also for the code of a sleeping room
  wake(id: RoomId): Outcome<"other-room-open" | "service-full", { readonly room: OpenRoom }>; // turn + 1
  sleep(asleep: Seen): void; // only an open room whose next turn this is
  close(id: RoomId): void;  // open or sleeping
  onPlayer(id: PlayerId): { readonly room: OpenRoom; readonly isSleeping: boolean } | null;
  get(id: RoomId): …the same form or null
  find(code: Code): …the same form or null
}
// domain/registry.ts
roomOn(paired: Paired): { room: OpenRoom; isSleeping: boolean } | null; // by the player, not by its owner
sleepRoom(asleep: Seen): void;
startRoom(room: OpenRoom, isPlayerOnline: boolean, wakes: Seen | null): Outcome<
  "no-such-speaker" | "stale-confirmation" | "player-offline" | "other-room-open" | "service-full" | "code-taken",
  { readonly room: OpenRoom; readonly isNew: boolean }  // isNew: reserved just now, also for a waking
>;
// domain/play.ts, playback.ts, room.ts
Play.again(id: PlayId, now: EpochMs): Play;
Playback.wakeUp(id: PlayId, now: EpochMs): void;
Room.fallAsleep(now: EpochMs): void;
Room.wakeUp(by: PersonId, play: PlayId, now: EpochMs): Events;  // { type: "room-woke", by }
Room.keptUntil: EpochMs;  // lastActivityAt + ROOM_KEPT_MS
Room.tick(now): Events & { readonly isQuiet: boolean };  // in place of `ended`
```

**Behaviour:**
- `startRoom` refuses in the order of the list above. It looks at the chosen player's room first: an open one is the answer, even if the player is offline. A sleeping one is woken only if `wakes` is its ID and turn. With none, `wakes` must be null. Task 3 adds what holds for a place that is only reserved.
- `nameOf`, `unpair` and `findRoom` know sleeping rooms; `whereToGo` leads to open ones only.
- `fallAsleep` stops the clock of the current song, ends a running vote without a result, and forgets an asked pick. It changes neither the last activity nor the pause.
- `wakeUp`: the last activity is now; the speaker counts as away from now; auto queue no longer rests, without a line in the activity; a pause by a person is lifted and one after failures stays. `Play.again` keeps the song, its position and whether it was ever heard, and gets the new ID, a full `START_TIMEOUT_MS` and no pause.
- Until Task 2, `room-work.ts` ends a room for which `tick` says `isQuiet`. `EndReason` goes. The deadline kind `end` becomes `sleep`; `endsWithoutSpeakerAt` becomes `sleepsWithoutSpeakerAt`.
- `readRegistryRecord` gives a place without a turn turn 1, and a record without `sleeping` an empty list, for both older forms. Task 4 proves it with data of the live version.
- `room.ts` is at the limit of 300 lines. It is one class, so a suppression comment with that reason is right if it does not fit.

- [ ] **Step 1: Write these tests:**

```ts
// open-rooms, registry
test("a sleeping room holds no place, and keeps its code from every other room", ...); // 20 more rooms open
test("waking takes a place again under the same ID and code, one turn later", ...);
test("waking is refused while the service is full or another room of the owner is open", ...);
test("a late step of an earlier sleep changes nothing", ...);
test("a start that saw no room does not wake a sleeping one", ...);
test("a start that saw an earlier sleep does not wake a room that has been awake since", ...);
test("a sleeping room is not woken for a player that is offline", ...);
test("unpairing and closing forget a sleeping room, and its code is free", ...);
test("two players of one owner each have their own room, one open and one sleeping", ...);
// room
test("the current song goes on after the sleep from where it stopped, as a new play with its full time to start", ...);
// 200 s long, lost at 70 s, asleep 5 days: positionSeconds 70, startDeadline === now + 60_000, other ID
test("a song that was never heard begins at its beginning", ...);
test("waking lifts a person's pause and keeps the one after failures", ...);
test("a running vote ends with the sleep, and the waiting songs keep their order", ...);
test("auto queue keeps its setting and no longer rests", ...);
test("a room is kept for 30 days after its last activity, also counted from before it slept", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: places and plays know a sleeping room`.

### Task 2: A room falls asleep, and is gone after 30 days

**Files:** core `ports/{room-store,room-steps,registry-steps}.ts`, `usecases/{room-work,run-room-event,room-view,connect-member,disconnect-member,rename-room,end-room,release-place,join-room,log-line}.ts`, the new room steps except waking, `sleeping-view.ts`, `finish-sleeping.ts`, `sleep-place.ts`; protocol `{to-page,from-page,log-line}.ts`; cloud `room-object.ts`, `registry-object.ts`, `room-player.ts`, `room-sockets.ts`, `room-pages.ts`, the three saved shapes; web `wording.ts`, `log-words.ts`, and `room-connection.ts` with `page-actions.ts` and `end-room.tsx` as far as the messages need it: an action keeps the turn of the view it was pressed on, also when it is sent again; tests and `test/usecases/world.ts`.

**Interfaces — Produces:**

```ts
// ports/room-store.ts, in RoomRecord. Both are missing in a room saved before sleeping rooms.
readonly turn?: number;           // 1 if missing. Even means asleep: nothing else says so
readonly holdsPlace?: boolean;    // asleep, but the Registry has not freed its place yet
// ports/room-steps.ts, besides create and rename. Each is one step inside the room, and passes time first.
sleep(seen: Seen): Promise<"asleep" | "stale" | "gone">;  // "asleep" if this step did it, and its place is free
settle(open: Seen): Promise<"open" | "asleep" | "gone">;  // is it open in this turn? "asleep": not, and never will be
admit(id: RoomId, profile: Profile): Promise<"in" | "sleeping" | "gone">;
end(seen: Seen): Promise<"ended" | "stale" | "gone">;     // "ended" once its place is free and it is deleted
// ports/registry-steps.ts, besides releasePlace. False if the Registry does not know the room.
sleepPlace(asleep: Seen): Promise<boolean>;
// usecases/run-room-event.ts
runRoomEvent(...)      // as today; refuses "room-sleeping" while asleep, before `act`
runAnyRoomEvent(...)   // the same, also while asleep: connect and disconnect a page, rename, end, and the steps above
// usecases/sleeping-view.ts
export type SleepingView = {
  readonly code: Code; readonly name: PlayerName | null;
  readonly speaker: PairingId | null;   // only for the owner, as in RoomView
  readonly role: Role; readonly owner: string; // the owner's display name
  readonly turn: number;
  readonly songs: number;               // the waiting ones and the current one
  readonly keptUntil: EpochMs;
};
// to-page.ts: { type: "sleeping", view: SleepingView }. RoomView gains `turn: number`, on the wire v.optional(number, 1).
// from-page.ts: every message that changes something, so all but "read-activity", gains turn: v.optional(number, 1):
// a page that does not know turns can only mean the first. MemberRequest gains `turn: number`.
// room-event, log-line: { type: "room-woke", by }
```

**Behaviour:**
- **In one save** the room becomes asleep: `Room.fallAsleep`, the next turn, no lookups, no results, `holdsPlace: true`. Its player is told `room-ended`, as today, and every page gets its `sleeping` view. The record still names the player, so that it can be told again.
- Then `finishSleeping` calls `sleepPlace` and saves `holdsPlace: false` and `player: null`, if the room is still in that turn. If the Registry knows the room in neither list, the room ends: it is the unreachable room of residual RC4.
- **While `holdsPlace` is true** the wake-up is 30 seconds away, and every event tells the player and all pages again and then tries to finish. So a stop between saving and telling leaves nobody behind, as with a room that is ending.
- The Registry's use cases call `settle`, `admit` and `end` where they called `isLive`, `letIn` and `close`, with the effect those had. Starting another speaker still ends the first room until Task 3.
- After that the only saved wake-up is `keptUntil`. Then it ends by today's path: `isClosing`, `releasePlace`, deleted. A room that is found both quiet and past 30 days ends at once.
- **`settle`** asks about an odd turn. If the room is in it, the answer is "open", and all its pages are sent their view again, so that a stop right after waking leaves no page on "sleeping". If the room sleeps in an earlier turn, it saves the even turn after the one it was asked about and answers "asleep": a waking that arrives later is then refused. This is what makes "the music does not start later" true. If the room is further on, the answer is "asleep" and nothing changes.
- Entering and leaving the page of a sleeping room is no activity, also when it was opened on purpose. A name given to the speaker reaches it.
- `connectMember` answers either view. Someone who was never in the room is refused `not-a-member`, as today.
- `admit`: while asleep, a member is "in" and a stranger "sleeping". `joinRoom` answers the stranger `room-sleeping` and counts no wrong code.
- **Every member action belongs to the turn that the page showed when it was pressed.** `runMemberAction` compares it after passing time and before anything else, also before the activity, and refuses `stale-confirmation` for another. In a sleeping room only `endRoom` passes after that. So nothing that was asked while the room was open changes its sleep or a later turn, and a question about ending it does not either.
- A player that reaches a sleeping room, with its first word or later, is told `room-ended`. Its socket keeps the turn in which it was let in, and its first word counts only in that turn. So nothing late reaches a later turn.
- The view of a page is compared as a whole message, so that changing from one kind to the other is always sent.

- [ ] **Step 1: Write these tests** (`fall-asleep.test.ts`, and the files of what changes):

```ts
test("after 3 quiet days a room sleeps with its songs, people, activity, volume and setting", ...);
test("after 3 days without its speaker a room sleeps", ...);
test("the speaker is told to stop, and every page sees that the room sleeps", ...);
test("falling asleep, stopped anywhere, ends asleep without a place by saved wake-ups alone", ...);
// atEveryStop on a due alarm, then only w.advance: one sleeper, same code and keptUntil, no place, no player;
// at every stop the player was told room-ended and the page its sleeping view
test("a sleeping room without pages neither reads nor writes until its last day", ...); // advance 26 days: counts equal
test("a sleeping room is gone 30 days after its last activity, with its code", ...);
test("opening its page does not keep a sleeping room longer, and costs no more than in an open room", ...);
test("nobody can change the music of a sleeping room", ...); // every member action: "room-sleeping", record unchanged
test("an action from an earlier turn, or without one, changes neither the queue nor the last activity", ...); // turn 1 against 2; Task 3 repeats it against 3
test("its owner ends a sleeping room, a guest cannot", ...);
test("an ending confirmed while the room was open does not end its sleep, and the other way round", ...); // also without a turn
test("a sleeping room, stopped anywhere while it ends or expires, is gone by saved wake-ups alone", ...); // also between place and record
test("a former member gets in by the code, a stranger is told that it sleeps, and no wrong code is counted", ...);
test("a new name reaches a sleeping room", ...);
test("an unreachable room ends in place of sleeping", ...);
test("a late report from before changes nothing", ...);
test("an ending that was saved before is carried out", ...);
```

Tests that say a room ends after 3 days now say that it sleeps.

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.** Words: "This room is sleeping." for `room-sleeping`; "Woke the room" for the activity line.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: a quiet room falls asleep in place of ending`.

### Task 3: Waking, switching and unpairing

**Files:** core `usecases/{start-room,settle-start,close-room,route-player,read-speakers,unpair-player,name-player,wake-registry,join-room}.ts`, `ports/room-steps.ts`, new `usecases/wake-sleeping-room.ts`; cloud `room-object.ts`, `registry-object.ts`, `room-entry.ts`, `probe/stand-ins.ts`; web `api.ts`, `wording.ts`, and `speaker-start.ts`, `speaker-change.ts` and `use-home.ts` as far as the new requests need it; their tests and `world.ts`.

**Interfaces — Consumes:** Task 1's `startRoom`, Task 2's steps. **Produces:**

```ts
// ports/room-steps.ts
/** Quiet if it is refused: the Registry always settles afterwards. */
wake(open: Seen, by: PersonId): Promise<void>; // the odd turn that was reserved
// usecases/start-room.ts
export type Wanted = {
  readonly pairing: PairingId;
  readonly wakes: Seen | null;   // the sleeping room that the button stood beside
  readonly sleeps: Seen | null;  // the open room on another speaker that the person agreed to put to sleep
};
// refusals as today, with "stale-confirmation" more, and "start-failed-after-sleep" in place of "start-failed-after-end"
// usecases/settle-start.ts
settleStart(deps, reserved: Seen): Promise<boolean>;
// usecases/close-room.ts
closeRoom(deps, seen: Seen): Promise<boolean>; // false if it is in another turn by now
// usecases/unpair-player.ts
export type Confirmed = { readonly pairing: PairingId; readonly room: Seen | null }; // open or sleeping
// usecases/read-speakers.ts
type Shown = { readonly id: RoomId; readonly code: Code; readonly turn: number };
Speaker = { pairing, name, isWaiting, room: Shown | null, sleeping: Shown | null };
// Registry object: startOrWake and unpairSpeaker in place of start and unpair.
// POST /api/rooms { pairing, wakes: {id, turn} | null, sleeps: {id, turn} | null }, all three required
// POST /api/unpair-player { pairing, room: {id, turn} | null }
```

**Behaviour:**
- **What was shown must still be so, before anything happens.** A published room on the chosen speaker is simply opened. Otherwise `wakes` must be what is there, and if `sleeps` is given, it must be this person's open room in exactly that turn, also when nothing else is in the way; if not, `stale-confirmation`. Only the sleep that this same request has carried out lifts the second condition for its further attempts.
- **The room accepts a waking** only while it sleeps, is not ending, and the turn offered is a later one. In that one save: the turn, `player: null`, `holdsPlace: false`, `hasHadPlayer: false`, `Room.wakeUp` with a new play ID. The same waking again changes nothing. Pages get the room's view.
- **Order of waking:** the Registry saves the place with the next turn and a wake-up in 30 seconds; the room is asked; `settleStart`.
- **A waking under way** is still shown as the sleep before it, in `readSpeakers` and for every comparison. A second request whose `wakes` is that sleep asks the room for the same turn and settles too, so both lead to the open room. Every other Start, and every **Unpair**, is refused `stale-confirmation` without touching the waking.
- **`settleStart`** asks `settle`, and then acts only on the place in the turn it asked about. "open": publishes it, as today with its name first, or answers true if it is published. "asleep": puts the place to sleep in the turn after it. "gone": frees it, with today's care for a room that is published meanwhile. If the Registry has the room asleep or in a later turn by then, nothing changes. Only an open room that is in neither list is ended, as today. `wakeRegistry` notes the turn together with the ID.
- **The speaker is told where to go, also after a stop.** Publishing moves the room from `starting` to `telling` in the Registry's record, `readonly telling?: readonly (readonly [RoomId, EpochMs])[]`, due in 30 seconds. After `go-to-room` was sent, it is taken out. `wakeRegistry` sends it again for what is due and still open, and takes it out. A room in `telling` is published like any other. This mends the same gap in today's start.
- So a start that never finished is "gone" and never becomes a sleeping room, and a waking that failed is asleep again.
- **`makeWay`** calls `sleep` in place of `closeRoom`. "stale" refuses the whole request.
- **`unpairPlayer`** compares ID and turn, open or sleeping, before it ends the room; the room compares them once more; "stale" and "gone" are refused. As today, it unpairs only if no room is left.
- **`routePlayer`** uses `settle` for a published place. A player of a sleeping room waits.
- **`joinRoom`** asks a room that is being woken like any other. Only a new room that is still starting is unknown, as today.
- In `api.ts` both `turn` and `sleeping` may be missing in the answer about speakers, and then mean 1 and null.
- **Home keeps working** with the new requests in this task, still with today's words: it sends what the card showed. What it looks like is Task 6.

- [ ] **Step 1: Write these tests** (`wake-sleeping-room.test.ts`, `start-room`, `unpair-player`, `join-room`):

```ts
test("the owner wakes the room: same ID, code, songs, people and activity, and the activity says who", ...);
test("the speaker is asked for the current song as a new play from where it stopped", ...); // fromSeconds 70, other play ID
test("waking, stopped anywhere, goes the way that the room had taken", ...);
// atEveryStop; note whether the room's record was awake; then only w.advance, no new request.
// not accepted: same code and keptUntil, no place, nothing played.
// accepted: one place, one "room-woke", one play by `follow`, every page on the room's view.
// The waiting player connects only when it gets `go-to-room`
test("a waking that arrives after the Registry gave up does not open the room", ...); // wake held back, advance 31 s, delivered
test("two wakings at once open the room once, and both lead there", ...); // one "room-woke", one play by `follow`, turn 3
test("waking is refused without the speaker, or while every place is taken, and nothing is lost", ...);
test("a Wake from before a later waking and sleep changes nothing", ...); // also one read while the waking was under way
test("while a room is being woken, an old Start and an Unpair are refused and the waking goes on", ...);
test("a late answer to settling does not touch a room that sleeps again", ...); // "open" held back, then a switch away
test("a late sleepPlace does not touch the next waking", ...);
test("a waking before the answer to sleepPlace plays only on the speaker's new connection", ...); // answer held back after the Registry saved
test("a Start beside no room does not wake one that fell asleep since", ...);
test("starting the other speaker puts the named room to sleep, and back again", ...);
test("a room that was not named, or is in another turn, is not put to sleep", ...);
test("agreeing after the named room has fallen asleep by itself, or is gone, starts nothing", ...);
test("a switch whose second half fails leaves the first room asleep, and says both", ...);
test("switching, stopped anywhere, settles by saved wake-ups alone and loses no room", ...); // atEveryStop, checked before any second try
test("a start that never finished does not become a sleeping room", ...);
test("unpairing deletes the room that was shown, and not its next sleep or waking", ...);
test("the first word of a player let in before the sleep does not replace the one after it", ...);
test("joining a room that is being woken counts no wrong code", ...);
test("a name given while a room is being woken is there when it opens", ...);
test("each speaker of an owner is led to its own room", ...);
test("a woken room stays paused after 3 failures until someone resumes", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.** Words: "Your other room is asleep, but this one could not start. Try again." for `start-failed-after-sleep`; "Another of your rooms is open. Check it, then try again." stays.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: the owner wakes a sleeping room`.

### Task 4: On Cloudflare's runtime, with saved data

**Files:** cloud `registry-record-shape.ts` and whatever the tests show; `test/{saved-registry,objects,switch-and-unpair,pair-and-join,room-connections}.test.ts`, new `test/sleeping.test.ts`.

**Behaviour:** The records of the live version are written into the tests as literal data, not made with the new code.

- [ ] **Step 1: Write these tests:**

```ts
test("a registry and a room saved by the live version open, and the room sleeps after 3 days with everything", ...);
// a paused current song, 3 waiting songs, auto queue off, the alarm really due: then code, position, log,
// and kept until 30 days after the activity of that time
test("an ending saved by the live version is carried out", ...);
test("a room sleeps and wakes again after both objects were unloaded", ...);
test("its page opens while it sleeps, sees it wake and sees it sleep again", ...);
test("the speaker waits while its room sleeps and enters the same room again", ...);
test("the old forms of starting, unpairing and ending are refused and end nothing", ...); // { ends }, room as text, an end without a turn while it sleeps
test("a room that cannot tell anyone when it falls asleep or wakes tells its open sockets later", ...); // sockets kept, no reconnect
test("a room has none of the steps that only know how to end it", ...); // close, isLive, letIn
test("the Registry cannot be reached while a room falls asleep: it sleeps, and frees its place later", ...);
```

- [ ] **Step 2: See them fail** where something is missing, **then implement.**
- [ ] **Step 3: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 4: Commit** `test: sleeping rooms on the real runtime and with saved data`.

### Task 5: The page of a sleeping room

**Files:** web new `sleeping-room.tsx`, `room-waking.ts`, `switch-question.ts`; `sign-in.tsx`, `room-connection.ts`, `room-visit.ts`, `room-page.tsx`, `one-panel.tsx`, `end-room.tsx`, `room-warnings.tsx`, `speaker-start.ts`, `speaker-questions.tsx`, `time-of-day.ts`, `icon.tsx` (moon), styles, `gallery/{main.tsx,room-scenes.ts}`; tests `room-connection`, `room`, `pages`.

**Interfaces — Produces:**

```ts
// room-connection.ts, in RoomState
readonly sleeping: SleepingView | null; // `view` is null then, and the other way round
end(turn: number): void;
// switch-question.ts
export type Switch = {
  readonly pairing: string; readonly called: string; readonly wakes: Seen | null; // null: a start
  readonly sleeps: Seen; readonly sleepsCalled: string;
};
export function switchQuestion(speakers: readonly Speaker[], pairing: string): Switch | null;
// speaker-questions.tsx
export function SwitchQuestion(props: { question: Switch | null; isBusy: boolean;
  agree(): void; cancel(): void; opener: … }): preact.JSX.Element;
// time-of-day.ts
export function dayOf(at: EpochMs): string; // "1 February", in English
```

**Behaviour:** section 6 of the design and the mockup, scenes `mine`, `theirs`, `stranger`, `end` and `back`. Also:
- Heading "IT is sleeping"; without a name "Room K7PX4M is sleeping". Below it "4 songs are kept until 1 February.", "1 song is kept until …", or with none "The room is kept until …". Others also read "Ask Robin to wake it.", with the owner's name.
- **Wake room** sends the room's ID, which the visit already has, its turn and `sleeps: null`. On `other-room-open` the page asks for the speakers and puts the question "Wake IT? The room at Living room goes to sleep. Its songs are kept." The question keeps everything it was asked with, and agreeing sends just that. Every other refusal is said on the panel. Success needs nothing more: the room shows itself.
- **End room** asks: "End this room?" "Its songs, its activity and its link are gone for good. The next start makes an empty room with a new link." In an open room the question stays as it is. Both send the turn that was shown when the dialog opened.
- When `sleeping` arrives, what was asked but not answered is dropped, dialogs close, and the panel takes the page. When `room` arrives on the same connection, the page shows the room and connects once more, because that connection has brought no activity.
- **A page that missed the sleep** sees it by the turn. When the first view after a reconnect has another turn than the last one, unanswered actions, searches and dialogs are dropped in place of being sent again. While the room sleeps, nothing but **End room** is sent, also by a volume that was still waiting.
- A sleeping room is remembered by the browser like an open one, with its name and its address, and counts as shown: when it ends before one's eyes, the page says so and does not try the code again.
- `room-sleeping` as the answer to joining: heading "This room is sleeping", "Try again when it is awake.", and **Home**. It is not sent back to the code field.
- The owner's offline warning: "… The room falls asleep on Tuesday at 18:40 if it stays away."
- Signing in says, beside the button and so on Home too: "We keep your name and picture so people can see who added a song. They are deleted with the room, at most 30 days after it was last used. We do not keep your email."

- [ ] **Step 1: Write these tests:**

```ts
test("an open room that falls asleep turns into its sleeping page, and back with its activity", ...);
test("the owner wakes the room from its page", ...); // body { pairing, wakes: { id, turn }, sleeps: null }
test("waking asks first when another speaker of the owner plays", ...);
test("a refused waking says why and keeps the button", ...);
test("ending a sleeping room asks first and sends the turn it showed", ...);
test("a sleeping room that ends before one's eyes says so, and its code is not tried again", ...);
test("others are told whom to ask, and have no buttons", ...);
test("a stranger is told that the room sleeps, and is not asked for another code", ...);
test("nothing asked before the sleep is sent after it, also by a page that missed it", ...); // turn 1, then turn 3 directly
test("signing in says how long the name is kept, on Home and in a room", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement,** with a gallery scene for each state named above, and one with a 40-letter name.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Look at every new scene** at 1366 × 768, 390 × 844 and 320 × 640, light and dark, beside the mockup. Use the page with only a keyboard.
- [ ] **Step 6: Commit** `feat: the page of a sleeping room`.

### Task 6: Home

**Files:** web `use-home.ts`, `speaker.ts`, `speaker-start.ts`, `speaker-change.ts`, `speaker-cards.tsx`, `speaker-questions.tsx`, `home-page.tsx`, `wording.ts`, `style/home.css`, `gallery/scenes.ts`; tests `home`, `pages`.

**Consumes:** Task 3's requests, Task 5's `switchQuestion` and `SwitchQuestion`.

**Behaviour:** the mockup's scenes `swap`, `home`, `menu`, `open`, `back` and `unpair`. Also:
- The card of a sleeping room says "Sleeping" with the moon, whether or not its speaker is there. **Wake** stands in place of **Start**, and is off in the same cases: while the speaker is looked for or not connected. So that the card still says why, an absent one reads "Sleeping, not connected".
- **Wake** and **Start** send the sleeping room the card showed, or null. After a waking, the page opens the room, as after a start.
- The three dots begin with **View room** for a sleeping room only. It opens its page and starts nothing.
- The question keeps what it was asked with. If the cards change meanwhile, it does not change from waking to starting.
- The question: "Start Living room?" or "Wake IT?", then "The room at IT goes to sleep. Its songs are kept."
- A switch that failed halfway: "The room at IT is asleep, but Living room could not start. Try again."
- **Unpair** says, if the card shows a room, open or sleeping: "Its room, with its songs and its link, is gone for good." In any case it goes on as today: "The speaker forgets its name and goes back to showing a pairing code."
- The browser forgets a room once it is neither open nor sleeping, and no longer when another speaker starts. The card "Back to" does not offer a room that has its own card, open or sleeping.

- [ ] **Step 1: Write these tests:**

```ts
test("a sleeping room has Wake in place of Start, and opens when it is awake", ...); // wakes: { id, turn }
test("waking asks first when the other speaker plays, and names the room that goes to sleep", ...);
test("View room opens the page of a sleeping room, also while its speaker is not connected", ...);
test("unpairing sends the room that was shown, open or sleeping", ...);
test("a room that woke and slept again since is not woken by the old card", ...); // refused; the new card is shown
test("a switch that put one room to sleep and started none says both", ...);
test("a room that fell asleep is still remembered, one that is gone is not", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement,** with a gallery scene for each state of the mockup, and one with two sleeping rooms.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Look at every new scene** as in Task 5.
- [ ] **Step 6: Commit** `feat: wake a speaker's room from Home`.

### Task 7: Documents and diagrams

**Files:** those of section 9 of the design, without what belongs to hosts: the column and the row for them, and "per person who runs it". `docs/diagrams/`.

- [ ] **Step 1: Change the documents.** Room design 7.1 to 7.3, 7.8, 7.9 and 8; page design groups 1, 5 and 6, which also link the new mockup; Architecture, the row for `OpenRooms`; Glossary: Open, Sleeping, Gone, Turn. RC4 in section 14 stays true. In the sleeping rooms design, mark step 1 as built.
- [ ] **Step 2: Bring the diagrams up to date** as `docs/diagrams/README.md` describes: `7-room-states` with sleeping, and each of the others that shows a room starting or ending.
- [ ] **Step 3:** `pnpm check`, exit code 0. **Commit** `docs: a room is open, sleeping or gone`.

## Before it goes live

- Codex reviews the whole branch once, with the Review Focus above. Only what a person would notice is fixed; rarer cases go on the list for later.
- **Trial on a local cloud:** the live version saves an open room with songs and a second paired speaker. The new version starts on that data. The room goes on; the other speaker starts and the room sleeps; it wakes with its songs, link and position; it is ended from its sleeping page.
- The Product Owner says yes to merging and deploying.
- **Right before the deploy** both 3-day clocks of each open room are checked; there are only the Product Owner's own rooms. They open each from Home, which counts as activity. Its page says that the speaker is connected, or shows an end that is at least a day away. Otherwise the speaker is connected first. No speaker is started or changed until the deploy is complete.

## After it is live

The Product Owner tries, and the result goes into `docs/checks/`:

1. At the office, with songs waiting in "IT": start "Living room". The question says that IT goes to sleep.
2. Scan the code of "IT": its page says that it sleeps.
3. Press **Wake** on "IT". The same songs are there, and the music goes on where it stopped.
