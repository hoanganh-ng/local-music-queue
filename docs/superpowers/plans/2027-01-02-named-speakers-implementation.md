# Named Speakers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An owner pairs several speakers, gives each a name such as "IT", and chooses which one plays. Everyone in the room sees the name.

**Architecture:** The Registry keeps, for each pairing, its owner, player and name. An open room belongs to one player, no longer only to an owner. The room keeps a copy of the name for its pages; the Registry sends it, by the same one step, before a new room is published and after each change. Pages know a speaker by its pairing ID, never by its player ID.

**Tech Stack:** As today. No new dependency. The player does not change and needs no release.

**Spec:** [Room design](../specs/2026-12-28-shared-speaker-room-design.md) sections 7.2 to 7.4; [page design](../specs/2026-12-31-page-design.md) sections 5, 6 (Home) and 7 (groups 4 and 6), with the [Home](../specs/2026-12-31-page-design/home.html) and [Room](../specs/2026-12-31-page-design/room.html) mockups. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Approaches

| Approach | Trade-off |
|---|---|
| **The name belongs to the speaker (chosen)** | Set once, there for every new room. Matches how the Product Owner described it on 2027-01-02: a room is a place with a name |
| The name belongs to one room | Smallest change, but it is typed again for each new room |
| Rooms that stay, with their link and songs | The same link every day, but names and songs are kept while nobody is there, and it needs rules for deleting them. The Product Owner chose to keep what works today |

## Global Constraints

- Branch `feature/named-speakers` from `dev`. One pull request. Nothing is merged or deployed without the Product Owner's yes.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- `MAX_PLAYERS_PER_OWNER = 10` and `PLAYER_NAME_MAX = 40`, in `domain/limits.ts`.
- **The speaker that is paired today stays paired**, and a room that is open during the deploy stays open. Saved data in today's form is read and brought to the new form; the first change saves it.
- Going back to the version before this one would not read the new saved form. A fault after the deploy is fixed forward. **(call)**
- `PLAYER_VERSION` stays 1. Room pages from before the deploy keep working. On a Home page left open from before, pairing and unpairing still work; asking about the speaker and starting a room say to try again until it is reloaded. **(call)**
- Nothing ends before it is certain: the open room ends only after a confirmation that names it, and only if the chosen speaker is online.
- A name is never logged. It is shown as text, never as HTML.
- Buttons are at least 44 pixels high. A button that is busy uses `aria-disabled`, never `disabled`. Gaps are steps of the scale.
- No automated test contacts YouTube or any other site.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, and commit only the task's files. The co-author line names the model that wrote the commit.

## Review Focus

- The registry saved today is read wrongly and the office speaker is no longer paired. (Task 1)
- The second speaker is sent into the first one's room, or plays its music too. (Task 1)
- A room is started in another tab between the question and the answer: it must not end without having been named. (Tasks 1 and 3)
- The answer to starting, naming or unpairing is lost on the way: the page finds out what really happened, and a second try harms nothing. (Task 3)
- A name of 40 wide letters, of emoji, or in Vietnamese or Arabic, on a phone 320 pixels wide. (Tasks 3 and 4)

---

### Task 1: Several players for one owner

**Files:** core `domain/{pairings,open-rooms,registry,limits}.ts`, a new `domain/player-name.ts`, `ports/registry-store.ts`, `usecases/{change-registry,pair-player,read-pairing,read-speaker,route-player,settle-start,start-room,unpair-player}.ts`, a new `usecases/name-player.ts`; `replace-player.ts` and `change-pairing.ts` go, with what unpairing still needs moved into `unpair-player.ts`; cloud `registry-object.ts`, `registry-record-shape.ts`, `registry-storage.ts`, `room-entry.ts`, `worker.ts`; the tests, `apps/cloud/probe/` and stand-ins that use them.

**Interfaces — Produces:**

```ts
// domain/player-name.ts
export type PlayerName = string & { readonly [brand]: "PlayerName" };
/** One line: control characters and line breaks become spaces, runs of spaces one, ends trimmed. Empty is null. */
export function parsePlayerName(text: string): Outcome<"name-too-long", { readonly name: PlayerName | null }>;

// domain/pairings.ts, in PairingsSnapshot
type Paired = { pairing: PairingId; ownerId: PersonId; playerId: PlayerId; name: PlayerName | null };

// domain/open-rooms.ts
type OpenRoom = { id: RoomId; code: Code; ownerId: PersonId; playerId: PlayerId };

// usecases/read-speaker.ts becomes read-speakers.ts
type Speaker = {
  pairing: PairingId; name: PlayerName | null; isWaiting: boolean;
  room: { id: RoomId; code: Code } | null;
};
readSpeakers(deps, by: PersonId): Promise<readonly Speaker[]>; // in the order they were paired
startRoom(deps, owner: Profile, wanted: { pairing: PairingId; ends: RoomId | null });
unpairPlayer(deps, by: PersonId, seen: { pairing: PairingId; room: RoomId | null });
namePlayer(deps, by: PersonId, pairing: PairingId, name: PlayerName | null);
```

| Request | Body | Answer |
|---|---|---|
| `GET /api/speakers`, in place of `GET /api/speaker` | | `{ speakers: Speaker[] }` |
| `POST /api/pair` | `{ code }` | `{ pairing }`, or refused as today without `has-player`, plus `too-many-players` 409 |
| `POST /api/rooms` | `{ pairing, ends }`, `ends` may be null | `{ room }`, or refused as today, plus `other-room-open`, `no-such-speaker` and `start-failed-after-end` 409 |
| `POST /api/name-speaker` | `{ pairing, name }` | `{}`, or refused `no-such-speaker`, `name-too-long` 409 |
| `POST /api/unpair-player` | `{ pairing, room }` | as today |

`POST /api/replace-player` goes in this task, with **Use another speaker**, its question and its words on Home. `GET /api/speaker` and a start without a body stay until Task 3, as thin forms over the speaker that was paired first, so that Home works after every task.

**Behaviour:**
- `pairingIds` leaves the registry record: each pairing carries its ID. The length of a name is counted in characters as a person sees them (`Intl.Segmenter`), which is the only limit a person meets. A request whose name has more than 1,000 code units has the wrong shape, 400.
- **Saved data:** `registry-record-shape.ts` accepts today's form beside the new one and turns it into the new one while loading: each owner's player, pairing ID, `name: null`, and the owner's player as the `playerId` of their open room, also of one that is still starting. `starting` keeps its form. Any other form is still refused as invalid.
- **Starting:** the speaker's own open room is answered as today. With another speaker's room open, `ends` must be that room's ID, else `other-room-open`. Offline is checked before anything ends. Then that room is closed with `closeRoom`, and the start goes on as today. If the other room is still starting, it is settled first and then treated as open or gone.
- **Trying again is safe.** With `ends` naming a room that is gone already, the start goes on. A close that is rejected is `try-again`, because nobody knows how it ended.
- A start that fails after the other room has ended is refused as `start-failed-after-end`, and can be tried again. Both pairings are as before. As today, a saved wake-up may still publish the room later; the page asks what is there.
- `readSpeakers` tells a room only once it is published. Until then its speaker has none.
- **Where a player goes:** only to a room with its own `playerId`. The owner's other players wait.
- Unpairing ends the room only if it is on that speaker. Another speaker's room plays on.
- Naming one's own speaker only. An unknown pairing and someone else's are both `no-such-speaker`. An empty name takes the name away.
- Pairing a player whose owner has 10 is refused before the code is used up.

- [ ] **Step 1: Write these tests.** Core, beside the existing ones adjusted to the new interfaces:

```ts
test("an owner has several players, and each stays paired", ...);
test("the eleventh player is refused and its code still works", ...);
test("only the player of the open room is sent to it", ...);
test("starting another player ends the named room first", ...);
test("starting another player while the room is not named ends nothing", ...);
test("starting another player that is offline ends nothing", ...);
test("a start that fails after the other room ended says so, and both stay paired", ...);
test("unpairing one player leaves the room of another", ...);
test("switching, stopped after each single step and tried again, ends with one room and both pairings", ...); // as in world.ts
test("a room still starting is not told to Home as open", ...);
test("a name is made one line, and a blank one takes it away", ...);
test("none and too-long are names like any other", ...);
test("40 emoji of several parts are a name, 41 letters are not", ...);
test("nobody names another person's player", ...);
```

In Cloudflare's local runtime, with real sockets:

```ts
test("a registry saved before names keeps its pairing and its open room", ...); // today's form, written out by hand
test("a start saved before names is finished by its wake-up alone, or its place released", ...);
test("the music moves from one speaker to the other, and both stay paired", ...);
test("a room started after the question is not ended", ...); // for starting and unpairing
test("naming needs our pages, a session and a body of the right shape", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.** On the web side only the replacing goes: `api.ts`, `wording.ts`, `use-home.ts`, `speaker-change.ts`, `speaker-panel.tsx`, `speaker-questions.tsx`, their scenes and tests.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: several paired players for one owner, each with a name`.

### Task 2: The room knows its name

**Files:** core `domain/room.ts`, `ports/room-steps.ts`, `usecases/{create-room,settle-start,name-player,room-view}.ts`, new `usecases/rename-room.ts` and `usecases/tell-name.ts`; protocol `to-page.ts`; cloud `room-object.ts`, `room-record-shape.ts`, `registry-object.ts`; their tests.

**Interfaces — Produces:**
- `RoomSteps.rename(id: RoomId, name: PlayerName | null): Promise<void>`. Quiet if the room is gone. `NewRoom` does not change: a room is created without a name.
- `tellName(deps, room: RoomId): Promise<void>`, not for adapters: reads the name the Registry holds for the room's player, sends it, reads again, and repeats while it has changed. The only way a name reaches a room.
- `RoomView` gains `name: string | null`, and `speaker: PairingId | null`, which only the owner gets and which **Rename** sends back. In `to-page.ts` both are `v.optional(v.nullable(...))`, because a room page may be newer than the room for a moment.

**Behaviour:**
- `settleStart` calls `tellName` once the room is live and before it publishes it. If that fails, the room stays unpublished and the saved wake-up tries again, as for any start that is not settled. So a name given during a start is never lost, and a room from before the deploy is not published without its name.
- `namePlayer` saves first, then calls `tellName` if the speaker has a room, also one still starting, and also when the name is the same as before, so a failed try is mended by the next one.
- If the room cannot be told, the request is refused with `try-again`; the saved name stays.
- A saved room without a name is a room without one. A new name is not activity, keeps no room open longer, and has no line in the activity.

- [ ] **Step 1: Write these tests:**

```ts
test("a room starts with its speaker's name", ...);
test("a new name reaches everyone in the open room", ...);
test("a name given while the room is being created is there when it opens", ...); // creation held back
test("two quick names, the first delivered last, leave the newer one in the room and the Registry", ...);
test("a name given while the room cannot be told is there after the next try", ...);
test("a room saved before names opens without one", ...);
test("only the owner is told which speaker it is", ...);
test("a new name does not keep a quiet room open", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: a room shows the name of its speaker`.

### Task 3: Home shows the speakers

**Files:** web `api.ts`, `home-page.tsx`, `use-home.ts`, `speaker.ts`, `speaker-change.ts`, `speaker-panel.tsx`, `speaker-questions.tsx`, `wording.ts`, `icon.tsx` (`pencil`, `unpair`), new files for the card and for the naming window, `style/home.css`, `gallery/scenes.ts`; `test/{home,pages}.test.tsx`. Cloud: the old forms of Task 1 go. The phone header's menu becomes a part that the card uses too.

**Consumes:** Task 1's requests.

**Behaviour:** group 6 of the page design and the Home mockup, state by state. Also:
- Wording that the mockup does not show: "This speaker is no longer paired with you." for `no-such-speaker`; "You have 10 speakers. Unpair one first." for `too-many-players`; "Use a shorter name." for `name-too-long`. For `start-failed-after-end`, the line of the page design under the cards. For `other-room-open` the page asks the cloud again and then asks the question about the room that is open now.
- The naming window opens after pairing for the `pairing` in the answer. If that answer was lost, the new speaker is the one that was not there before. Enter saves. The window is `Name this speaker`, the field `Where does it stand?`. The field has no `maxlength`, which would cut emoji apart.
- **The naming window closes only when the cloud has said yes.** Without an answer, or refused, the field and **Save** stay with the reason, even if the card already shows the new name: the room may not have it yet.
- After a refused or unanswered start the page asks what is there. It opens the wanted speaker's room if there is one, and says why not only if there is none.
- A lost answer to unpairing counts as done only if that pairing is gone, whatever the others do.
- **Rename** opens the same window with the present name, all of it selected.
- The second try after 3 seconds for a speaker that is not back yet stays, for all of them in one request.
- Returning to the tab asks again and never takes away what is being typed, an open window or an open menu.
- The focus goes back to the three dots after a window. After unpairing it goes to the heading.
- The steps, without cards, are shown while there is no speaker at all, as today.

- [ ] **Step 1: Write these tests:**

```ts
test("each speaker has a card with its name and what it is doing", ...);
test("starting a speaker opens its room", ...);
test("starting the other speaker asks first and names the room that ends", ...);
test("a room opened in another tab is asked about before it ends", ...);
test("a lost answer to starting is looked up", ...);
test("a switch that ended one room and started none says both", ...);
test("pairing asks for a name, and Not now leaves it out", ...);
test("two speakers without a name can be told apart, in the questions too", ...);
test("renaming shows the new name on the card", ...);
test("a name that is refused or unanswered stays in the field, also when the card shows it", ...);
test("unpairing one speaker leaves the others", ...);
test("adding a speaker can be cancelled and ends nothing", ...);
test("coming back to the tab keeps the typed name and the open menu", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement,** with a gallery scene for every state of the mockup, and one with a 40-letter name.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Look at every new scene** at 1366 × 768, 1000 × 700, 390 × 844 and 320 × 640, light and dark, beside the mockup. Use the page with only a keyboard.
- [ ] **Step 6: Commit** `feat: choose and name your speakers on Home`.

### Task 4: The name in the room

**Files:** web `room-contents.tsx`, `current-song.tsx`, `room-name.tsx`, `phone-header.tsx`, `room-dialogs.tsx`, `invite.tsx`, `style/{room,phone-header}.css`, `gallery/room-scenes.ts`; their tests. Records: `docs/diagrams/`.

**Consumes:** `name` and `speaker` of Task 2; the naming window of Task 3; `POST /api/name-speaker`.

**Behaviour:**
- With a name: the name alone, without the word "Room" and without the wide letter spacing of a code. Without one: "Room K7PX4M" as today. Screen readers hear "Room IT".
- The name stays in the middle although the pencil stands beside it. It ends in "…" before it meets the edge or a button.
- The pencil and the phone's **Rename** both open the window through `DialogOpener`, so the song's side moves inside its provider.
- The pencil and **Rename** are there only when `speaker` is. A view without the two fields counts as a room without a name. Saving waits for the cloud's answer; the name itself then comes with the room's view, for everyone alike.
- The page for a link opened while signed out keeps saying "Join room K7PX4M".

- [ ] **Step 1: Write these tests:**

```ts
test("a named room shows its name to guests, without a pencil", ...);
test("the owner renames the room with the pencil, and everyone sees it", ...);
test("a room without a name shows its code", ...);
test("the phone's menu has Rename for the owner only", ...);
test("Invite names the room and keeps the code", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement,** with gallery scenes for a short and a 40-letter name as owner and as guest, and for the naming window.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Look at every new scene** at the sizes of Task 3.
- [ ] **Step 6: Bring the diagrams up to date** as `docs/diagrams/README.md` describes: at least `7-room-states`, which says what happens when the speaker changes.
- [ ] **Step 7: Commit** `feat: show the room's name instead of its code`.

## Before it goes live

- Codex reviews the whole branch once, with the Review Focus above. Only what a person would notice is fixed; rarer cases go on the list for later.
- With a copy of the form that is saved today, a local cloud starts, still has its speaker, and plays.
- The Product Owner says yes to merging and deploying.

## After it is live

The Product Owner tries, and the result goes into `docs/checks/`:

1. Name the office speaker "IT", start it, and look at the room as a guest.
2. At home: add the second speaker, name it, start it. The "IT" room ends, after a question.
3. Back at the office: **Start** on "IT", without a pairing code.
