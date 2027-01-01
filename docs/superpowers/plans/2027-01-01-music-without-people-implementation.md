# Music Without People Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When nobody has a song waiting, the music goes on with similar songs. The owner can switch that off, and everyone can see what happened in the room.

**Architecture:** The rules for auto queue and the activity log exist and are tested, and the room already asks the player for similar songs. The player still answers with nothing, and the cloud keeps the log to itself. This plan makes the player answer, sends the log to pages, and adds the line at the end of the queue and the activity list. Pages hold no rules: the room says what comes after the queue.

**Tech Stack:** As today. No new dependency.

**Spec:** [Page design](../specs/2026-12-31-page-design.md), section 5 "Less text", section 7 group 3 and section 9, with the [Room mockup](../specs/2026-12-31-page-design/room.html), states "Auto pick next", "Auto queue off", "No similar song found" and "Auto queue resting"; [room design](../specs/2026-12-28-shared-speaker-room-design.md), sections 7.5, 7.6, 7.8 and 9. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Begin only after the Product Owner approves this plan. Branch `feature/music-without-people` from `dev`.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, signatures, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- Nothing from group 4, and nothing from "Kept for a later round" in the page design.
- A room that is open during the deploy goes on: what it saved before must still load. `PLAYER_VERSION` stays 1, because a player from before still works; it only finds no similar songs.
- Pages left open during the deploy keep working: fields and messages are only added, never removed or renamed.
- The cloud is deployed before the player is restarted. The cloud of today closes the connection at an answer with more than 15 songs.
- The log is read only when a page opens or asks for older lines, 50 at a time.
- Buttons are at least 44 pixels high. A button that is off uses `aria-disabled`, never `disabled`.
- One column at 860 pixels and below. Laptop reference 1366 by 768. Phones from 360 pixels wide.
- No automated test contacts YouTube or any other site.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, commit only the task's files with the message given, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Measured first

On 2027-01-01, with the player's own `yt-dlp`, for four songs:

| Asked for | Different songs | Time |
|---|---|---|
| 15 | 15 | about 1.5 s |
| 60 | 42 to 60 | about 2.4 s |
| 120 | 57 to 120 | about 3.3 s |

- A song without a mix, such as 10 hours of rain, gives only itself.
- Long mixes repeat songs.
- The room never picks one of the last 50 songs. With 15 songs in an answer, an office that added one song in the morning would go quiet after about 14 more. So the answer needs more than 50.

## Review Focus

- One song added in the morning and nobody at the page: the music goes on past 50 songs. (Task 1)
- Long titles in Vietnamese or with emoji: an answer over 32 KB closes the player's connection in the middle of a song. (Task 1)
- Something happens in the room while a page is opening or reconnecting: no line is missing or shown twice. (Tasks 3 and 5)
- Picking fails: the page must not promise similar songs that will not come. (Task 2)
- The queue changes all the time while the owner is on the switch: a quick second press does not switch it back, and the focus stays. (Task 4)

## File map

| Task | Creates | Changes |
|---|---|---|
| 1 | none | core `limits.ts`; protocol `fields.ts`; player `yt-dlp.ts`, `cloud-connection.ts`, `main.ts`; their tests |
| 2 | none | core `room-view.ts`; protocol `to-page.ts`, `from-page.ts`; cloud `room-pages.ts`; web and gallery sample views; their tests |
| 3 | protocol `log-line.ts` | core `read-activity.ts`; protocol `to-page.ts`, `from-page.ts`; cloud `room-pages.ts`, `room-sockets.ts`; their tests |
| 4 | web `src/queue-end.tsx`, `style/queue-end.css` | web `page-actions.ts`, `room-connection.ts`, `queue-list.tsx`, `icon.tsx`; tests, gallery |
| 5 | web `src/{activity-log.ts,activity.tsx,log-words.tsx}`, `style/activity.css` | web `room-connection.ts`, `room-contents.tsx`; tests, gallery |
| 6 | `docs/checks/<date>-music-without-people.md` | `README.md`, `docs/diagrams/` |

---

### Task 1: The player finds similar songs

**Interfaces — Produces:**
- `MIX_FROM_PLAYER = 60` in `limits.ts`. `playerFoundVideos` accepts up to 60.
- `findMix(run: RunProgram, seed: VideoId): Promise<FoundVideo[] | null>` in `yt-dlp.ts`. Arguments, in this order: `--ignore-config --flat-playlist --skip-download --playlist-items 1:100 --dump-json -- https://www.youtube.com/watch?v=<seed>&list=RD<seed>`. Each song once, in YouTube's order, at most 60, and never more than 24,000 bytes as JSON in UTF-8: songs beyond that are left out. Null if `yt-dlp` fails.
- `cloud-connection.ts` takes `findMix: (seed: VideoId) => Promise<readonly FoundVideo[] | null>` beside `search`, and answers `find-mix` with `found`.

The player does not choose: live, long and recent songs stay in the answer, and the room leaves them out.

- [ ] **Step 1: Write the failing tests**

```ts
// player, yt-dlp.test.ts
test("asks for the mix of one song, with these arguments", async () => {});
test("gives each song of a mix once, and at most 60", async () => { /* 100 lines, 30 of them repeated: 60 */ });
test("leaves out the last songs of a mix that would be too big to send", async () => {
  /* 60 songs with titles of 300 "ế": the JSON is at most 24,000 bytes and the first songs are kept */
});
test("a mix that cannot be read is null", async () => {});

// player, cloud-connection.test.ts, in place of "a mix is still answered with nothing"
test("a mix is answered with what was found", async () => {});
test("a mix that fails is answered with null", async () => {});
test("a mix for a room that was left is not sent", async () => {});

// protocol, messages.test.ts
test("an answer may hold 60 songs, and not 61", () => {});

// core, switch-auto-queue.test.ts
test("one person's song keeps the music going for 55 songs", async () => {
  /* every mix answers the same 60 songs, the seed first; each pick starts and ends: 55 auto songs, none repeated within 50 */
});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run yt-dlp cloud-connection messages switch-auto-queue`.
- [ ] **Step 3: Implement.** Reading many songs is shared with the search.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: find similar songs`.

### Task 2: What comes after the queue

**Interfaces — Produces:**
- `RoomView.afterQueue: "similar-songs" | "needs-a-song" | "nothing-found" | "resting" | "stops"`, in core and `to-page.ts`. `isAutoQueueOn` stays. The first line that fits:

| Situation | Value |
|---|---|
| Switched off | `stops` |
| Resting | `resting` |
| A person's song is playing, starting or waiting, and no failed picking | `similar-songs` |
| Nothing to go by: no seed | `needs-a-song` |
| Picking failed, and no person's song waiting: the room wants no other pick until someone adds a song | `nothing-found` |
| Otherwise | `similar-songs` |

Picking has failed when the room still names a pick it asked for and no lookup for it is left. While the lookup runs, it has not.

- `FromPage` gains `switch-auto-queue` with `command` and `isOn: boolean`, for `switchAutoQueue`. The cloud sends the usual `answer`.

- [ ] **Step 1: Write the failing tests**

```ts
// core, switch-auto-queue.test.ts
test("the view says what comes after the queue", async () => {
  /* new room: needs-a-song; first song waiting, starting, playing: similar-songs; mix on its way, pick waiting, pick playing: similar-songs */
});
test("a failed mix is told to every page, and a new song takes it back", async () => {
  /* null, empty, only unsuitable songs, and no answer in 15 s: each nothing-found, then similar-songs */
});
test("off, resting and awake again are told", async () => { /* stops, resting, then similar-songs after any action */ });

// protocol, messages.test.ts: accepts switch-auto-queue; refuses a missing isOn and "on"

// cloud, room-connections.test.ts
test("the owner switches the auto queue, every page sees it, and a guest is refused", async () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run switch-auto-queue messages room-connections`.
- [ ] **Step 3: Implement.** Update the sample views in web tests and the gallery.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: tell pages what comes after the queue`.

### Task 3: The log reaches pages

**Interfaces — Produces:**
- `readActivity` also answers `hasOlder: boolean`: whether the room still keeps lines older than the last one answered. False for an empty page.
- `LogLine` as a message shape in `log-line.ts`, one entry for every kind of event. A test fails when core gains a kind that the protocol lacks.
- `ToPage` gains:

| Message | Fields | When |
|---|---|---|
| `log` | `lines`, oldest first | Live, to every member's page. The room makes it already; the cloud stops dropping it |
| `activity` | `before: number \| null`, `lines`, newest first, at most 50, `hasOlder` | `before` null: once after `room` in every connection. A number: the answer to `read-activity` |

- `FromPage` gains `read-activity` with `command` and `before`, a whole number from 1. Its answer is `activity`, not `answer`.

Reading the log is not activity, as today. It changes nothing and is not remembered as a command.

- [ ] **Step 1: Write the failing tests**

```ts
// core, join-room.test.ts
test("a page of the log says whether the room keeps older lines", async () => {
  /* 0, 50, 51 and 501 entries; the last page of 501 ends at cursor 2 and has none older */
});

// protocol, messages.test.ts: every kind of line is accepted; before 0 and 0.5 are refused

// cloud, room-connections.test.ts
test("a page gets the newest 50 lines when it opens, and older ones on request", async () => {});
test("a line is told live to every page, without account IDs", async () => {});
test("a page that was away gets the newest lines again", async () => {});
test("who is not a member cannot read the log", async () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run join-room messages room-connections`.
- [ ] **Step 3: Implement.** If `room-pages.ts` gets too big, split by purpose.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: send the activity log to pages`.

### Task 4: The end of the queue

**Interfaces — Consumes:** `afterQueue` and `switch-auto-queue` of Task 2, `onePress`.

**Interfaces — Produces:**
- `RoomConnection.switchAutoQueue(isOn: boolean): void`, not sent again while unanswered.
- `QueueEnd({ connection, view })` in `queue-end.tsx`, the last part of the queue's section.
- `IconName` gains `"auto" | "stop"`, drawn as in the mockup.

Behaviour:

- The line is always there, also below an empty queue, where it replaces "Nothing is waiting. Add a song."
- Whoever has `switch-auto-queue` gets the switch: `role="switch"`, name and tooltip "Auto queue". It shows the room's `isAutoQueueOn`, never a guess, and is off while the connection is lost or an answer is due.
- It works while the speaker is offline.
- A refusal is shown where the queue's other refusals are.
- When a new song comes in or the line changes, the focus stays on the switch. Nothing on the line is announced by itself, except the switch's own state.

Wording, exact:

| `afterQueue` | Icon | Words |
|---|---|---|
| `similar-songs` | `auto` | "Then similar songs" |
| `needs-a-song` | `auto`, soft | "Add a song. Similar ones follow." |
| `nothing-found` | `auto`, soft | "No similar song found. Add one." |
| `resting` | `auto`, soft | "Resting. Add a song to go on." |
| `stops` | `stop`, soft | "Then the music stops" |

- [ ] **Step 1: Write the failing tests**

```tsx
// room.test.tsx
test("the line after the queue says what the room says", async () => { /* all five */ });
test("the owner switches the auto queue, and a quick second press does nothing", async () => {
  /* one { type: "switch-auto-queue", isOn: false }; aria-checked changes with the view, and the focus stays */
});
test("a guest sees the line and no switch", async () => {});
test("the switch cannot be used while the connection is lost", async () => {});
```

Take the switch off the list in "controls that do not work yet are absent".

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: each value, for owner and guest. Look at each at 1366 by 768, 390 and 360 wide, light and dark.
- [ ] **Step 5: Commit** `feat: show and switch what comes after the queue`.

### Task 5: The activity list

**Interfaces — Consumes:** `log`, `activity` and `read-activity` of Task 3.

**Interfaces — Produces:**
- `ActivityLog` in `activity-log.ts`: what the page knows of the log. `RoomState.activity: { readonly lines: readonly LogLine[]; readonly hasOlder: boolean; readonly isAsking: boolean }`, newest first.
- `RoomConnection.readOlder(): void`, not sent again while unanswered, and not repeated after a lost connection.
- `Activity({ connection })` in `activity.tsx`, between the queue and **End room**.

How lines are joined, by `cursor`:

- Each cursor is shown once. Live lines that came before the first `activity` are kept.
- The first `activity` of a connection joins what the page has if they touch or overlap. If lines are missing between them, it replaces the older ones.
- An answer to `read-activity` counts only if its `before` is the oldest line the page has.
- At most 500 lines are kept; the oldest go first.

Behaviour:

- Closed, it is the heading "Activity" and the latest sentence on one line. Open, it is the list. A page starts with it closed.
- A line is its icon, its sentence and the time of day in the reader's own way of writing it, from the cloud's time. The title of a song is darker than the rest. The icon is hidden from screen readers.
- **Show older** is an `OpeningButton` with the `down` icon, below the list while `hasOlder`. After a press the focus stays on it. If it goes, the focus moves to the heading line.
- It is not a live region.
- It is set aside with the queue while results are open.

Wording, exact; names and titles come from the line:

| Line | Icon | Words |
|---|---|---|
| `joined` | `invite` | "Tom joined" |
| `song-added`, `song-removed`, `song-moved` | `add`, `close`, `up` | "Tom added Numb", "Tom removed Numb", "Minh moved Numb" |
| `auto-picked` | `auto` | "Auto queue picked Numb" |
| `song-started` | `play` | "Numb started" |
| `song-skipped`, by a person or a vote | `skip` | "Minh skipped Numb", "Guests skipped Numb" |
| `song-failed` | `alert` | "Numb would not play: this song is not available", with the line's reason, its first letter small |
| `paused`, `resumed` | `pause`, `play` | "Minh paused the music", "Minh resumed the music" |
| `vote-opened` | `against` | "A vote to skip started" |
| `vote-closed` | `against`, or `favour` if kept | "Vote to skip: 4 skip, 1 keep" |
| `auto-queue-switched` | `auto`, or `stop` if off | "Minh switched auto queue on", "Minh switched auto queue off" |
| `auto-queue-rested`, `auto-queue-woke` | `auto` | "Auto queue is resting", "Auto queue is back" |
| `paused-after-failures` | `alert` | "The music stopped after songs would not play" |
| `player-lost`, `player-returned` | `sound` | "The speaker disconnected", "The speaker is back" |

- [ ] **Step 1: Write the failing tests**

```ts
// activity-log.test.ts
test("a line that arrives before the list is kept, and none is shown twice", () => {});
test("after a lost connection the lists are joined, or the old one goes if lines are missing", () => {});
test("older lines are added at the end, and a late answer about another place is ignored", () => {});
test("keeps the newest 500 lines", () => {});

// room.test.tsx
test("every kind of activity has its words", async () => { /* the table above */ });
test("the latest line shows while closed, and follows the room", async () => {});
test("older lines come on request, once for a quick double press", async () => {});
test("when nothing older is left the focus goes to the heading", async () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run activity-log room.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: closed, open with every kind, open with one line, long names and titles. Look at each at 1366 by 768, 390 and 360 wide, light and dark.
- [ ] **Step 5: Commit** `feat: show what happened in the room`.

### Task 6: Check it for real

- [ ] **Step 1: By hand, locally,** with a second, real player and real YouTube. One song, then nobody: at least 5 auto songs in a row, skipping ahead. A person's song replaces the waiting pick, and not the playing one. Remove a pick: another comes. Switch off and on. A song without a mix: the page says none was found. Activity open during all this, in Chrome, Firefox and WebKit at phone size, with a page that loses its connection and returns. Once with only a keyboard. Light and dark.
- [ ] **Step 2: Cost.** From the rows that one page opening reads and writes locally, work out a party's share again, as in the [early usage check](../../checks/2026-12-31-early-usage.md). Expected: about 70,000 of 250,000 rows read, and no more rows written for an opening than today. Stop and ask if it is over the budget.
- [ ] **Step 3: Diagrams and README.** Say of each diagram whether it still matches, and update those that do not. Commit `docs: describe auto queue and activity`.
- [ ] **Step 4: Fresh review** of the whole branch against the design, then fix what it finds.
- [ ] **Step 5: Pull request into `dev`.** The Product Owner merges.
- [ ] **Step 6: Deploy,** only when the Product Owner says so: the cloud first, then restart the player. The current song stops for a few seconds and goes on from about the same place.
- [ ] **Step 7: With the Product Owner,** on the real address: let the queue run out and hear what follows, switch it off and on, read the activity. Record it in `docs/checks/<date>-music-without-people.md`, without names or emails.

## Known limits

- If YouTube does not answer once, the room is quiet until someone adds a song, as the room design says (7.6). The page now says so. Look at it again after some weeks of real use.
- After 3 hours without anyone opening or using a page, auto queue rests (7.6). Opening a page wakes it.

## Who builds

Tasks 1 to 3 go to Grok, tasks 4 and 5 to Claude Sonnet, as in group 2. Claude Opus coordinates, reviews each task, commits, and does Task 6. The Product Owner merges and decides on deploying.
