# Music Without People Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When nobody has a song waiting, the music goes on with similar songs. The owner can switch that off, and everyone can see what happened in the room.

**Architecture:** The rules for auto queue and the activity log exist and are tested, and the room already asks the player for similar songs. The player still answers with nothing, and the cloud keeps the log to itself. This plan makes the player answer, sends the log to pages, and adds the line at the end of the queue and the activity list. Pages hold no rules: the room says what comes after the queue.

**Tech Stack:** As today. No new dependency.

**Spec:** [Page design](../specs/2026-12-31-page-design.md), section 5 "Less text", section 7 group 3 and section 9, with the [Room mockup](../specs/2026-12-31-page-design/room.html), states "Auto pick next", "Auto queue off", "No similar song found" and "Auto queue resting", at laptop and phone size; [room design](../specs/2026-12-28-shared-speaker-room-design.md), sections 7.5, 7.6, 7.8 and 9. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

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
- Someone scrolls up in the activity, or pulls the drawer, while the room goes on: what they look at does not move. (Tasks 5 and 6)
- The queue changes all the time while the owner is on the switch: a quick second press does not switch it back, and the focus stays. (Task 4)

## File map

| Task | Creates | Changes |
|---|---|---|
| 1 | none | core `limits.ts`; protocol `fields.ts`; player `yt-dlp.ts`, `cloud-connection.ts`, `main.ts`; their tests |
| 2 | none | core `room-view.ts`; protocol `to-page.ts`, `from-page.ts`; cloud `room-pages.ts`; web and gallery sample views; their tests |
| 3 | protocol `log-line.ts` | core `log-line.ts`, `read-activity.ts`, `room-work.ts`; protocol `to-page.ts`, `from-page.ts`; cloud `room-pages.ts`, `room-sockets.ts`; their tests |
| 4 | web `src/queue-end.tsx`, `style/queue-end.css` | web `page-actions.ts`, `room-connection.ts`, `queue-list.tsx`, `icon.tsx`; tests, gallery |
| 5 | web `src/{activity-log.ts,activity.tsx,chat.tsx,log-words.ts}`, `style/chat.css` | web `room-connection.ts`, `room-contents.tsx`, `icon.tsx`; tests, gallery |
| 6 | web `src/{activity-drawer.tsx,use-pull.ts}`, `style/drawer.css` | web `room-contents.tsx`; tests, gallery |
| 7 | `docs/checks/<date>-music-without-people.md` | `README.md`, `docs/diagrams/` |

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
- A line says whether it is the reader's own: every event with `person` or `by` gains `isMine: boolean`, false when a vote did it. `vote-opened` gets neither, so that nobody learns who opened it, not even the person. `entry` gains `videoId` beside `title`. `toLogLine(entry, members, reader: PersonId)`; live lines are made for each page's own person.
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
test("a line is marked as the reader's own, live and read back, and for nobody else", async () => {});
test("the line for an opened vote does not say it is the reader's own", async () => {});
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

- [ ] **Step 2: See them fail:** `pnpm vitest run join-room messages room-connections`. The test with every kind of line changes with the new fields.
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

### Task 5: Activity as a chat

**Interfaces — Consumes:** `log`, `activity` and `read-activity` of Task 3.

**Interfaces — Produces:**
- `ActivityLog` in `activity-log.ts`: what the page knows of the log. `RoomState.activity: { readonly lines: readonly LogLine[]; readonly hasOlder: boolean; readonly isAsking: boolean }`, oldest first.
- `RoomConnection.readOlder(): void`, not sent again while unanswered, and not repeated after a lost connection.
- `Chat({ connection })` in `chat.tsx`: **Show older** and the lines, in their own scrolling area. Task 6 uses it too.
- `Activity({ connection })` in `activity.tsx`, between the queue and **End room**, above 860 pixels only.
- `wordsOf(line: LogLine): { readonly words: string; readonly title: string | null }` in `log-words.ts`.
- `IconName` gains `"chat"`, drawn as in the mockup.

How lines are joined, by `cursor`:

- Each cursor is shown once. Live lines that came before the first `activity` are kept.
- The first `activity` of a connection joins what the page has if they touch or overlap. If lines are missing between them, it replaces the older ones.
- An answer to `read-activity` counts only if its `before` is the oldest line the page has.
- At most 500 lines are kept; the oldest go first.

Behaviour:

- Closed, the box is the icon, the heading "Activity" and the latest sentence with its name, on one line. Open, the chat is at most 380 pixels high. A page starts with it closed.
- What a person did is a bubble: the song's picture if there is one, and the words. Messages in a row from one person show the name once, above the first, and the circle once, beside the last.
- The circle has the first letter of the name, and a colour made from the name that is the same on every page. Google's pictures are not used: the pages' security header does not allow them.
- The reader's own bubbles are on the right, without name and circle.
- No icons in the chat. What the room did is a plain line in the middle.
- The time of day stands above the first line and wherever 10 minutes or more passed between two lines, in the reader's own way of writing it, from the cloud's time.
- It opens at the newest line and follows new ones while the reader is at the bottom. Otherwise nothing they look at moves, also when older lines arrive above.
- **Show older** is an `OpeningButton` with the `up` icon, above the lines while `hasOlder`. After a press the focus stays on it. If it goes, the focus moves to the chat's scrolling area, which can be scrolled with the keyboard.
- It is an ordered list and not a live region. Screen readers hear a full sentence with the name for every line, also for the reader's own: "You added Numb".
- It is set aside with the queue while results are open.

Wording, exact; names and titles come from the line. Titles in bubbles are bold.

| Line | Where | Words |
|---|---|---|
| `song-added`, `song-removed`, `song-moved` | Bubble | "Added Numb", "Removed Numb", "Moved Numb" |
| `song-skipped` by a person | Bubble | "Skipped Numb" |
| `paused`, `resumed` | Bubble | "Paused the music", "Resumed the music" |
| `auto-queue-switched` | Bubble | "Switched auto queue on", "Switched auto queue off" |
| `joined` | Middle | "Tom joined" |
| `auto-picked` | Middle | "Auto queue picked Numb" |
| `song-started` | Middle | "Numb started" |
| `song-skipped` by a vote | Middle | "Guests skipped Numb" |
| `song-failed` | Middle | "Numb would not play: this song is not available", with the line's reason, its first letter small |
| `vote-opened` | Middle | "A vote to skip started" |
| `vote-closed` | Middle | "Vote to skip: 4 skip, 1 keep" |
| `auto-queue-rested`, `auto-queue-woke` | Middle | "Auto queue is resting", "Auto queue is back" |
| `paused-after-failures` | Middle | "The music stopped after songs would not play" |
| `player-lost`, `player-returned` | Middle | "The speaker disconnected", "The speaker is back" |

- [ ] **Step 1: Write the failing tests**

```ts
// activity-log.test.ts
test("a line that arrives before the list is kept, and none is shown twice", () => {});
test("after a lost connection the lists are joined, or the old one goes if lines are missing", () => {});
test("older lines are added above, and a late answer about another place is ignored", () => {});
test("keeps the newest 500 lines", () => {});

// room.test.tsx
test("every kind of activity has its words", async () => { /* the table above, and the spoken sentence */ });
test("messages in a row show the name and the circle once, and the reader's own neither", async () => {});
test("the time shows above the first line and after 10 quiet minutes", async () => { /* 9:59 apart: once */ });
test("the latest line shows while closed, and follows the room", async () => {});
test("older lines come on request, once for a quick double press", async () => {});
test("when nothing older is left the focus stays in the chat", async () => {});

// contrast.test.ts
test("bubbles, the lines between them and the circles are readable in every colour", () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run activity-log room.test contrast.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: closed, open with every kind for owner and guest, open with one line, long names and titles. Look at each at 1366 by 768, light and dark.
- [ ] **Step 5: Commit** `feat: show what happened in the room`.

### Task 6: The drawer on phones

**Interfaces — Consumes:** `Chat` and `RoomState.activity` of Task 5.

**Interfaces — Produces:**
- `ActivityDrawer({ connection, view })` in `activity-drawer.tsx`, at 860 pixels and below only: the tab and a modal `<dialog>` with the icon, "Activity", **Close** and the chat at full height.
- `usePull` in `use-pull.ts`: follows a finger or mouse on the tab, or on the open drawer, and says whether it opens or closes.

Behaviour:

- The tab is 26 by 76 pixels on the right edge, 96 pixels above the bottom, with the `chat` icon. Its name is "Activity", or "Activity, something new".
- The dot appears when a line by another person arrives, counted from when the page opened, and goes when the drawer opens. Songs that start and the reader's own actions make none, or it would always be there.
- A tap opens it. A pull follows the finger, and opens if let go past a third of the way or quickly.
- It closes with **Close**, Escape, a tap beside it, or a swipe to the right by the same measure. Scrolling up and down in the chat never closes it. The focus returns to the tab.
- No swipe from the bare edge: phone browsers use it to go back or forward.
- The tab is away while a vote runs or results are open. A drawer that is open when a vote starts stays open, and the vote is there once it closes.
- With reduced motion the drawer appears without sliding, and a pull still follows the finger.

- [ ] **Step 1: Write the failing tests**

```tsx
// room.test.tsx
test("a tap on the tab opens the activity, and Close gives the focus back", async () => {});
test("the dot shows for what others do, not for the reader or a song that starts", async () => {});
test("the tab is away during a vote and while results are open", async () => {});

// use-pull.test.ts
test("a pull past a third or a quick one opens, a short slow one does not", () => {});
test("a move that is more down than sideways is a scroll", () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test use-pull`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: the tab with and without its dot over a long queue, the drawer open. Look at each at 390 and 360 wide, light and dark. Over a long queue the tab may cover at most 12 pixels of a button's edge, never its icon.
- [ ] **Step 5: Commit** `feat: pull the activity out on phones`.

### Task 7: Check it for real

- [ ] **Step 1: By hand, locally,** with a second, real player and real YouTube. One song, then nobody: at least 5 auto songs in a row, skipping ahead. A person's song replaces the waiting pick, and not the playing one. Remove a pick: another comes. Switch off and on. A song without a mix: the page says none was found. Activity open during all this, in Chrome, Firefox and WebKit at phone size, with a page that loses its connection and returns. The drawer by touch: tap, pull, half a pull, swipe away, scroll. Once with only a keyboard. Light and dark.
- [ ] **Step 2: Cost.** From the rows that one page opening reads and writes locally, work out a party's share again, as in the [early usage check](../../checks/2026-12-31-early-usage.md). Expected: about 70,000 of 250,000 rows read, and no more rows written for an opening than today. Stop and ask if it is over the budget.
- [ ] **Step 3: Diagrams and README.** Say of each diagram whether it still matches, and update those that do not. Commit `docs: describe auto queue and activity`.
- [ ] **Step 4: Fresh review** of the whole branch against the design, then fix what it finds.
- [ ] **Step 5: Pull request into `dev`.** The Product Owner merges.
- [ ] **Step 6: Deploy,** only when the Product Owner says so: the cloud first, then restart the player. The current song stops for a few seconds and goes on from about the same place.
- [ ] **Step 7: With the Product Owner,** on the real address: let the queue run out and hear what follows, switch it off and on, read the activity on a laptop, and pull it out on a real phone. Record it in `docs/checks/<date>-music-without-people.md`, without names or emails.

## Known limits

- If YouTube does not answer once, the room is quiet until someone adds a song, as the room design says (7.6). The page now says so. Look at it again after some weeks of real use.
- After 3 hours without anyone opening or using a page, auto queue rests (7.6). Opening a page wakes it.

## Who builds

Tasks 1 to 3 go to Grok, tasks 4 to 6 to Claude Sonnet, as in group 2. Claude Opus coordinates, reviews each task, commits, and does Task 7. The Product Owner merges and decides on deploying.
