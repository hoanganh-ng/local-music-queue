# Sleeping Rooms Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A room that goes quiet, or whose owner plays somewhere else, falls asleep with its link, songs and activity, and its owner wakes it again within 30 days.

**Architecture:** The room decides whether it is asleep and keeps everything in its one record. The Registry keeps the place: open or sleeping, with the same ID and code. Each waking is a new **opening**, a number that only grows. Every step between the two, and every confirmation, names the opening it is about, so a late one changes nothing.

**Tech Stack:** As today. No new dependency. The player does not change and needs no release.

**Spec:** [Sleeping rooms and hosts](../specs/2027-01-02-sleeping-rooms-design.md): sections 4, 6, 7 and 9, only step 1 of section 8. Its mockup is [sleeping.html](../specs/2026-12-31-page-design/sleeping.html). Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Branch `feature/sleeping-rooms`. One pull request. Nothing is merged or deployed without the Product Owner's yes.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- **No hosts and no requests.** The owner runs every room. Nothing is built for them early, apart from the activity line that says who woke a room.
- Falling asleep: 3 days (`ROOM_INACTIVE_MS`, `PLAYER_AWAY_MS`, unchanged). Gone: `ROOM_KEPT_MS = 2_592_000_000`, 30 days after `lastActivityAt`.
- Neither falling asleep nor waking may end in deleting the room.
- Saved data of the version that is live now is read: a place or room without an opening is in opening 1, and is open. A room that had already saved its ending ends.
- Going back to the version before this one is not supported. A fault after the deploy is fixed forward, as for named speakers.
- **Parts of two versions refuse each other.** A step between Worker, Registry and Room whose meaning changes gets a new name, and the old one goes. During the few seconds in which they differ, a request fails and is tried again, and nothing is ended by mistake. See "While it is being deployed".
- `PLAYER_VERSION` stays 1.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, and commit only the task's files. Adapters and stand-ins that must change for `pnpm check` to pass belong to the task that changes the port. The co-author line names the model that wrote the commit.

## Review Focus

- **Wake** is pressed twice, or in two tabs: one opening, and the song starts once. (Task 3)
- A dialog stands open while the room falls asleep, or is woken and sleeps again. Its button does nothing, and the page shows how things are now. (Tasks 3, 5 and 6)
- A room that was open before the deploy, with songs and a paused current song, goes quiet: it sleeps with all of it. (Task 4)
- Someone scans the code on the wall while the room sleeps, for the first time, or after a visit weeks ago. (Tasks 3 and 5)
- A phone shows the sleeping page for days, loses its connection and comes back after the room has been woken: it shows the room with its activity. (Task 5)

## While it is being deployed

| Meets | What happens |
|---|---|
| Old page, new cloud | Its **Start** and its **Unpair** of a speaker with a room are refused, because their form has changed. It says to try again, and works after a reload. A room page that hears that its room sleeps keeps showing what it showed, and its buttons are refused |
| Old Worker or old Registry, new Room | `close`, `isLive` and `letIn` are gone, so the request fails. Nothing ends |
| New Registry, old Room | `sleep`, `wake`, `settle`, `admit` and `end` do not exist there, so the request fails. Nothing ends |
| New Room, old Registry | `sleepPlace` fails. The room is asleep already, keeps its place, and tries again every 30 seconds |
| Old Room, its 3 days run out at that moment | It ends, as that version promised. An ending that was saved is carried out |

## Files

| File | Is responsible for |
|---|---|
| core `domain/open-rooms.ts` | Places: open and sleeping, one per player, openings, codes |
| core `domain/registry.ts` | Who may start or wake which player's room |
| core `domain/{play,playback,room,room-schedule,limits,room-event}.ts` | What a room keeps while asleep, and how it goes on |
| core `usecases/room-work.ts`, `run-room-event.ts` | The one path for events, now also for a sleeping room |
| core `usecases/sleeping-view.ts` (new) | What the page of a sleeping room shows |
| core `usecases/finish-sleeping.ts` (new) | Freeing the place after the room has saved that it sleeps |
| core `usecases/{sleep-own-room,wake-sleeping-room,settle-opening,end-own-room,admit}.ts` (new; the last three replace `close-own-room`, `is-room-live`, `let-in`) | The steps the Registry asks of a room |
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
  readonly opening: number; // 1 for a new room, one more for each waking, also one that failed
};
/** A room as it was shown to someone, or as one step found it. */
export type Seen = { readonly id: RoomId; readonly opening: number };
export type OpenRoomsSnapshot = {
  readonly rooms: readonly OpenRoom[];
  readonly sleeping: readonly OpenRoom[]; // without a place; `opening` is the one that is over
};
class OpenRooms {
  open(room): …as today; "code-taken" also for the code of a sleeping room
  wake(id: RoomId): Outcome<"other-room-open" | "service-full", { readonly room: OpenRoom }>; // opening + 1
  sleep(seen: Seen): void;  // only an open room in that opening
  close(id: RoomId): void;  // open or sleeping
  onPlayer(id: PlayerId): { readonly room: OpenRoom; readonly isSleeping: boolean } | null;
  get(id: RoomId): …the same form or null
  find(code: Code): …the same form or null
}
// domain/registry.ts
roomOn(paired: Paired): { room: OpenRoom; isSleeping: boolean } | null; // by the player, not by its owner
sleepRoom(seen: Seen): void;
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
- `startRoom` refuses in the order of the list above. It looks at the chosen player's room first: an open one is the answer, whatever `wakes` says and even if the player is offline. A sleeping one is woken only if `wakes` names its ID and opening. With none, `wakes` must be null.
- `nameOf`, `unpair` and `findRoom` know sleeping rooms; `whereToGo` leads to open ones only.
- `fallAsleep` stops the clock of the current song, ends a running vote without a result, and forgets an asked pick. It changes neither the last activity nor the pause.
- `wakeUp`: the last activity is now; the speaker counts as away from now; auto queue no longer rests, without a line in the activity; a pause by a person is lifted and one after failures stays. `Play.again` keeps the song, its position and whether it was ever heard, and gets the new ID, a full `START_TIMEOUT_MS` and no pause.
- `EndReason` goes. The deadline kind `end` becomes `sleep`; `endsWithoutSpeakerAt` becomes `sleepsWithoutSpeakerAt`.
- `readRegistryRecord` gives a place without an opening opening 1, and a record without `sleeping` an empty list, for both older forms. Task 4 proves it with data of the live version.
- `room.ts` is at the limit of 300 lines. It is one class, so a suppression comment with that reason is right if it does not fit.

- [ ] **Step 1: Write these tests:**

```ts
// open-rooms, registry
test("a sleeping room holds no place, and keeps its code from every other room", ...); // 20 more rooms open
test("waking takes a place again under the same ID and code, one opening later", ...);
test("waking is refused while the service is full or another room of the owner is open", ...);
test("putting an earlier opening to sleep changes nothing", ...);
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
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0. Until Task 2, a room whose time is over still ends.
- [ ] **Step 5: Commit** `feat: places and plays know a sleeping room`.

### Task 2: A room falls asleep, and is gone after 30 days

**Files:** core `ports/{room-store,room-steps,registry-steps}.ts`, `usecases/{room-work,run-room-event,room-view,connect-member,disconnect-member,rename-room,end-room,release-place,join-room,log-line}.ts`, the new room steps except waking, `sleeping-view.ts`, `finish-sleeping.ts`, `sleep-place.ts`; protocol `{to-page,from-page,log-line}.ts`; cloud `room-object.ts`, `registry-object.ts`, `room-player.ts`, `room-pages.ts`, the three saved shapes; web only the words that `wording.ts` and `log-words.ts` must have; tests and `test/usecases/world.ts`.

**Interfaces — Produces:**

```ts
// ports/room-store.ts, in RoomRecord. Both are missing in a room saved before sleeping rooms.
readonly opening?: number;                               // the newest this room knows of; 1 if missing
readonly sleep?: { readonly hasPlace: boolean } | null;  // null or missing while open
// ports/room-steps.ts, besides create and rename. Each is one step inside the room, and passes time first.
sleep(seen: Seen): Promise<"asleep" | "stays" | "gone">;  // "asleep" once its place is free too
settle(seen: Seen): Promise<"open" | "asleep" | "gone">;  // is it open in this opening?
admit(id: RoomId, profile: Profile): Promise<"in" | "sleeping" | "gone">;
end(seen: Seen): Promise<"ended" | "stays" | "gone">;     // "ended" once its place is free and it is deleted
// ports/registry-steps.ts, besides releasePlace. False if the Registry does not know the room.
sleepPlace(seen: Seen): Promise<boolean>;
// usecases/run-room-event.ts
runRoomEvent(...)      // as today; refuses "room-sleeping" while asleep, before `act`
runAnyRoomEvent(...)   // the same, also while asleep: connect and disconnect a page, rename, end, and the steps above
// usecases/sleeping-view.ts
export type SleepingView = {
  readonly code: Code; readonly name: PlayerName | null;
  readonly speaker: PairingId | null;   // only for the owner, as in RoomView
  readonly role: Role; readonly owner: string; // the owner's display name
  readonly opening: number;
  readonly songs: number;               // the waiting ones and the current one
  readonly keptUntil: EpochMs;
};
// to-page.ts: { type: "sleeping", view: SleepingView }. RoomView gains `opening: number`, on the wire v.optional(number, 1).
// from-page.ts: "end-room" gains opening: v.optional(number, 1).
// room-event, log-line: { type: "room-woke", by }
```

**Behaviour:**
- **In one save** the room becomes asleep: `Room.fallAsleep`, `player: null`, no lookups, no results, `sleep: { hasPlace: true }`. Its player is told `room-ended`, as today, and every page gets its `sleeping` view.
- Then `finishSleeping` calls `sleepPlace` and saves `hasPlace: false`, but only if the room still sleeps in that opening. If the Registry does not know the room, it ends: it is the unreachable room of residual RC4. While `hasPlace` is true the room's wake-up is 30 seconds away, and any event tries again.
- The Registry's use cases call `settle`, `admit` and `end` where they called `isLive`, `letIn` and `close`, with the effect those had. Starting another speaker still ends the first room until Task 3.
- After that the only saved wake-up is `keptUntil`. Then it ends by today's path: `isClosing`, `releasePlace`, deleted. A room that is found both quiet and past 30 days ends at once.
- `settle` for an opening the room has not reached yet saves that number and answers "asleep". A late waking for that number is then refused. This is what makes "the music does not start later" true.
- Entering and leaving the page of a sleeping room is no activity, also when it was opened on purpose. A name given to the speaker reaches it.
- `connectMember` answers either view. Someone who was never in the room is refused `not-a-member`, as today.
- `admit`: while asleep, a member is "in" and a stranger "sleeping". `joinRoom` answers the stranger `room-sleeping` and counts no wrong code.
- `endRoom` takes the opening that was shown and refuses `stale-confirmation` for another.
- A player that reaches a sleeping room, with its first word or later, is told `room-ended`. So a late report cannot reach a later opening.
- The view of a page is compared as a whole message, so that changing from one kind to the other is always sent.

- [ ] **Step 1: Write these tests** (`fall-asleep.test.ts`, and the files of what changes):

```ts
test("after 3 quiet days a room sleeps with its songs, people, activity, volume and setting", ...);
test("after 3 days without its speaker a room sleeps", ...);
test("the speaker is told to stop, and every page sees that the room sleeps", ...);
test("falling asleep, stopped anywhere, ends asleep without a place by saved wake-ups alone", ...); // atEveryStop
test("a sleeping room without pages neither reads nor writes until its last day", ...); // advance 26 days: counts equal
test("a sleeping room is gone 30 days after its last activity, with its code", ...);
test("opening its page does not keep a sleeping room longer, and costs no more than in an open room", ...);
test("nobody can change the music of a sleeping room", ...); // every member action: "room-sleeping", record unchanged
test("its owner ends a sleeping room, a guest cannot", ...);
test("an ending confirmed for an earlier opening changes nothing", ...);
test("a former member gets in by the code, a stranger is told that it sleeps, and no wrong code is counted", ...);
test("a new name reaches a sleeping room", ...);
test("an unreachable room ends in place of sleeping", ...);
test("a late report or hello from before changes nothing", ...);
test("an ending that was saved before is carried out", ...);
```

Tests that say a room ends after 3 days now say that it sleeps.

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.** Words: "This room is sleeping." for `room-sleeping`; "Woke the room" for the activity line.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: a quiet room falls asleep in place of ending`.

### Task 3: Waking, switching and unpairing

**Files:** core `usecases/{start-room,settle-start,close-room,route-player,read-speakers,unpair-player,name-player,wake-registry,join-room}.ts`, `ports/room-steps.ts`, new `usecases/wake-sleeping-room.ts`; cloud `room-object.ts`, `registry-object.ts`, `room-entry.ts`, `probe/stand-ins.ts`; `wording.ts`; their tests and `world.ts`.

**Interfaces — Consumes:** Task 1's `startRoom`, Task 2's steps. **Produces:**

```ts
// ports/room-steps.ts
/** Quiet if it is refused: the Registry always settles afterwards. */
wake(seen: Seen, by: PersonId): Promise<void>;
// usecases/start-room.ts
export type Wanted = {
  readonly pairing: PairingId;
  readonly wakes: Seen | null;   // the sleeping room that the button stood beside
  readonly sleeps: Seen | null;  // the open room on another speaker that the person agreed to put to sleep
};
// refusals as today, with "stale-confirmation" more, and "start-failed-after-sleep" in place of "start-failed-after-end"
// usecases/settle-start.ts
settleStart(deps, seen: Seen): Promise<boolean>;
// usecases/close-room.ts
closeRoom(deps, seen: Seen): Promise<boolean>; // false if it is in another opening by now
// usecases/unpair-player.ts
export type Confirmed = { readonly pairing: PairingId; readonly room: Seen | null }; // open or sleeping
// usecases/read-speakers.ts
type Shown = { readonly id: RoomId; readonly code: Code; readonly opening: number };
Speaker = { pairing, name, isWaiting, room: Shown | null, sleeping: Shown | null };
// Registry object: startOrWake and unpairSpeaker in place of start and unpair.
// POST /api/rooms { pairing, wakes: {id, opening} | null, sleeps: {id, opening} | null }, all three required
// POST /api/unpair-player { pairing, room: {id, opening} | null }
```

**Behaviour:**
- **The room accepts a waking** only while it sleeps, is not ending, and knows no opening as high as the one offered. In that one save: `opening`, `sleep: null`, `hasHadPlayer: false`, `Room.wakeUp` with a new play ID. The same waking again changes nothing. Pages get the room's view.
- **Order of waking:** the Registry saves the place with the next opening and a wake-up in 30 seconds; the room is asked; `settleStart`. A second request that finds a waking under way asks the room for the same opening and settles too, so both lead to the open room.
- **`settleStart`** asks `settle` and then acts only if the Registry still has the room in that opening: "open" publishes it, as today with its name first; "asleep" puts the place back to sleep; "gone" frees it, with today's care for a room that is published meanwhile. An open room that has no place at all is ended, as today.
- So a start that never finished is "gone" and never becomes a sleeping room, and a waking that failed is "asleep" again.
- **`makeWay`** calls `sleep` in place of `closeRoom`, and only for the room and opening in `sleeps`. A room that turns out to sleep or to be gone already is put right without asking.
- **`unpairPlayer`** compares ID and opening, open or sleeping, before it ends the room, and the room compares them once more.
- **`routePlayer`** uses `settle` for an open place. A player of a sleeping room waits.
- **`joinRoom`** treats a room that is being woken as what it is for its people, not as a wrong code. Only a new room that is still starting is unknown, as today.
- **`readSpeakers`:** a room that is being woken is still shown as sleeping.

- [ ] **Step 1: Write these tests** (`wake-sleeping-room.test.ts`, `start-room`, `unpair-player`, `join-room`):

```ts
test("the owner wakes the room: same ID, code, songs, people and activity, and the activity says who", ...);
test("the speaker is asked for the current song as a new play from where it stopped", ...); // fromSeconds 70, other play ID
test("waking, stopped anywhere, ends open with one place or asleep without one", ...); // atEveryStop, then only wake-ups
test("a waking that arrives after the Registry gave up does not open the room", ...); // wake held back, advance 31 s, delivered
test("two wakings at once open the room once, and both lead there", ...); // one "room-woke", opening 2
test("waking is refused without the speaker, or while every place is taken, and nothing is lost", ...);
test("a Wake from before a later waking and sleep changes nothing", ...);
test("a Start beside no room does not wake one that fell asleep since", ...);
test("starting the other speaker puts the named room to sleep, and back again", ...);
test("a room that was not named, or is in another opening, is not put to sleep", ...);
test("a switch whose second half fails leaves the first room asleep, and says both", ...);
test("switching, stopped after each step and tried again, loses no room", ...); // atEveryStop
test("a start that never finished does not become a sleeping room", ...);
test("unpairing deletes the sleeping room that was shown, and no other", ...);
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
// the saved alarm of that version, a paused current song, 3 waiting songs
test("an ending saved by the live version is carried out", ...);
test("a room sleeps and wakes again after both objects were unloaded", ...);
test("its page opens while it sleeps, sees it wake and sees it sleep again", ...);
test("the speaker waits while its room sleeps and enters the same room again", ...);
test("the old forms of starting and unpairing are refused and end nothing", ...); // { ends }, room as text
test("a room has none of the steps that only know how to end it", ...); // close, isLive, letIn
test("the Registry cannot be reached while a room falls asleep: it sleeps, and frees its place later", ...);
```

- [ ] **Step 2: See them fail** where something is missing, **then implement.**
- [ ] **Step 3: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 4: Commit** `test: sleeping rooms on the real runtime and with saved data`.

### Task 5: The page of a sleeping room

**Files:** web new `sleeping-room.tsx`, `room-waking.ts`, `switch-question.ts`; `room-connection.ts`, `room-visit.ts`, `room-page.tsx`, `one-panel.tsx`, `end-room.tsx`, `room-warnings.tsx`, `speaker-start.ts`, `speaker-questions.tsx`, `time-of-day.ts`, `icon.tsx` (moon), styles, `gallery/room-scenes.ts`; tests `room-connection`, `room`, `pages`.

**Interfaces — Produces:**

```ts
// room-connection.ts, in RoomState
readonly sleeping: SleepingView | null; // `view` is null then, and the other way round
end(opening: number): void;
// switch-question.ts
export type Switch = { readonly pairing: string; readonly called: string; readonly sleeps: Seen; readonly sleepsCalled: string };
export function switchQuestion(speakers: readonly Speaker[], pairing: string): Switch | null;
// speaker-questions.tsx
export function SwitchQuestion(props: { question: Switch | null; verb: "Start" | "Wake"; isBusy: boolean;
  agree(): void; cancel(): void; opener: … }): preact.JSX.Element;
// time-of-day.ts
export function dayOf(at: EpochMs): string; // "1 February", in English
```

**Behaviour:** section 6 of the design and the mockup, scenes `mine`, `theirs`, `stranger`, `end` and `back`. Also:
- Heading "IT is sleeping"; without a name "Room K7PX4M is sleeping". Below it "4 songs are kept until 1 February.", "1 song is kept until …", or with none "The room is kept until …". Others also read "Ask Robin to wake it.", with the owner's name.
- **Wake room** sends the room, its opening and `sleeps: null`. On `other-room-open` the page asks for the speakers and puts the question "Wake IT? The room at Living room goes to sleep. Its songs are kept." Once it is agreed to, it sends the room that was named. Every other refusal is said on the panel. Success needs nothing more: the room shows itself.
- **End room** asks: "End this room?" "Its songs, its activity and its link are gone for good. The next start makes an empty room with a new link." In an open room the question stays as it is. Both send the opening that was shown when the dialog opened.
- When `sleeping` arrives, what was asked but not answered is dropped, dialogs close, and the panel takes the page. When `room` arrives after it, the page shows the room and connects once more, because a page that slept has no activity yet.
- A sleeping room is remembered by the browser like an open one, with its name and its address.
- `room-sleeping` as the answer to joining: heading "This room is sleeping", "Try again when it is awake.", and **Home**. It is not sent back to the code field.
- The owner's offline warning: "… The room falls asleep on Tuesday at 18:40 if it stays away."
- Signing in says: "We keep your name and picture so people can see who added a song. They are deleted with the room, at most 30 days after it was last used. We do not keep your email."

- [ ] **Step 1: Write these tests:**

```ts
test("an open room that falls asleep turns into its sleeping page, and back with its activity", ...);
test("the owner wakes the room from its page", ...); // body { pairing, wakes: { id, opening }, sleeps: null }
test("waking asks first when another speaker of the owner plays", ...);
test("a refused waking says why and keeps the button", ...);
test("ending a sleeping room asks first and sends the opening it showed", ...);
test("others are told whom to ask, and have no buttons", ...);
test("a stranger is told that the room sleeps, and is not asked for another code", ...);
test("nothing asked before the sleep is sent after it", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement,** with a gallery scene for each state named above, and one with a 40-letter name.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Look at every new scene** at 1366 × 768, 390 × 844 and 320 × 640, light and dark, beside the mockup. Use the page with only a keyboard.
- [ ] **Step 6: Commit** `feat: the page of a sleeping room`.

### Task 6: Home

**Files:** web `api.ts`, `use-home.ts`, `speaker.ts`, `speaker-start.ts`, `speaker-change.ts`, `speaker-cards.tsx`, `speaker-questions.tsx`, `home-page.tsx`, `wording.ts`, `style/home.css`, `gallery/scenes.ts`; tests `home`, `pages`.

**Consumes:** Task 3's requests, Task 5's `switchQuestion` and `SwitchQuestion`.

**Behaviour:** the mockup's scenes `swap`, `home`, `menu`, `open`, `back` and `unpair`. Also:
- In `api.ts` both `opening` and `sleeping` may be missing, and then mean 1 and null.
- The card of a sleeping room says "Sleeping" with the moon, whether or not its speaker is there. **Wake** stands in place of **Start**, and is off in the same cases: while the speaker is looked for or not connected. So that the card still says why, an absent one reads "Sleeping, not connected".
- **Wake** and **Start** send the sleeping room the card showed, or null. After a waking, the page opens the room, as after a start.
- The three dots begin with **View room** for a sleeping room only. It opens its page and starts nothing.
- The question: "Start Living room?" or "Wake IT?", then "The room at IT goes to sleep. Its songs are kept."
- A switch that failed halfway: "The room at IT is asleep, but Living room could not start. Try again."
- **Unpair** says, if the card shows a room, open or sleeping: "Its room, with its songs and its link, is gone for good." In any case it goes on as today: "The speaker forgets its name and goes back to showing a pairing code."
- The browser forgets a room once it is neither open nor sleeping, and no longer when another speaker starts. The card "Back to" does not offer a room that has its own card, open or sleeping.

- [ ] **Step 1: Write these tests:**

```ts
test("a sleeping room has Wake in place of Start, and opens when it is awake", ...); // wakes: { id, opening }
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

- [ ] **Step 1: Change the documents.** Room design 7.1 to 7.3, 7.8, 7.9 and 8; page design groups 1, 5 and 6, which also link the new mockup; Architecture, the row for `OpenRooms`; Glossary: Open, Sleeping, Gone, Opening. RC4 in section 14 stays true. In the sleeping rooms design, mark step 1 as built.
- [ ] **Step 2: Bring the diagrams up to date** as `docs/diagrams/README.md` describes: `7-room-states` with sleeping, and each of the others that shows a room starting or ending.
- [ ] **Step 3:** `pnpm check`, exit code 0. **Commit** `docs: a room is open, sleeping or gone`.

## Before it goes live

- Codex reviews the whole branch once, with the Review Focus above. Only what a person would notice is fixed; rarer cases go on the list for later.
- **Trial on a local cloud:** the live version saves an open room with songs and a second paired speaker. The new version starts on that data. The room goes on; the other speaker starts and the room sleeps; it wakes with its songs, link and position; it is ended from its sleeping page.
- The Product Owner says yes to merging and deploying.

## After it is live

The Product Owner tries, and the result goes into `docs/checks/`:

1. At the office, with songs waiting in "IT": start "Living room". The question says that IT goes to sleep.
2. Scan the code of "IT": its page says that it sleeps.
3. Press **Wake** on "IT". The same songs are there, and the music goes on where it stopped.
