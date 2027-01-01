# New Layout And Activity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Room page is arranged as the Product Owner asked, and everyone can see what happened in the room.

**Architecture:** The cloud starts sending the activity log, which exists and is tested, to pages. The Room page gets a new frame around the parts it has: a dock or a header, tabs, and the field in its new place. The chat is one component, in a tab on laptops and in a drawer on phones.

**Tech Stack:** As today. No new dependency.

**Spec:** [Page design](../specs/2026-12-31-page-design.md), section 5, section 7 group 4 and section 9, with the [Room mockup](../specs/2026-12-31-page-design/room.html) at laptop and phone size; [room design](../specs/2026-12-28-shared-speaker-room-design.md), sections 7.8, 8 and 9. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Begin only after [music without people](2027-01-01-music-without-people-implementation.md) is merged and the Product Owner says go. Branch `feature/new-layout-and-activity` from `dev`.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, signatures, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- Nothing from group 5, and nothing from "Kept for a later round" in the page design.
- Pages left open during the deploy keep working: fields and messages are only added, never removed or renamed.
- The log is read only when a page opens or asks for older lines, 50 at a time.
- Buttons are at least 44 pixels high. A button that is off uses `aria-disabled`, never `disabled`.
- Laptop reference 1366 by 768. The phone layout is at 860 pixels and below, from 360 pixels wide.
- Nothing depends on hover.
- No automated test contacts YouTube or any other site.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, commit only the task's files with the message given, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- Something happens in the room while a page is opening or reconnecting: no line is missing or shown twice. (Tasks 1 and 4)
- The phone's keyboard opens and closes: the field, its results and a running vote stay whole and in place. (Tasks 2 and 7)
- A window is made narrow, or a tablet is turned, with text in the field or a dialog open: nothing typed is lost. (Task 2)
- Someone scrolls up in the activity, or pulls the drawer, while the room goes on: what they look at does not move. (Tasks 4 and 5)
- A touch laptop without a mouse: every action in the dock can be reached and understood. (Task 2)

## File map

| Task | Creates | Changes |
|---|---|---|
| 1 | protocol `log-line.ts` | core `log-line.ts`, `read-activity.ts`, `room-work.ts`; protocol `to-page.ts`, `from-page.ts`; cloud `room-pages.ts`, `room-sockets.ts`; their tests |
| 2 | web `src/{dock.tsx,phone-header.tsx,room-name.tsx}`, `src/style/` for them | web `room-contents.tsx`, `top-bar.tsx` (removed), `invite.tsx`, `end-room.tsx`, `owner-controls.tsx`, `volume.tsx`, `results-panel.tsx`, `icon.tsx`, styles; tests, gallery |
| 3 | web `src/room-tabs.tsx`, its style | web `room-contents.tsx`, `queue-list.tsx`; tests, gallery |
| 4 | web `src/{activity-log.ts,chat.tsx,log-words.ts}`, style of the chat | web `room-connection.ts`, `room-tabs.tsx`; tests, gallery |
| 5 | web `src/{activity-drawer.tsx,use-pull.ts}`, style of the drawer | web `room-contents.tsx`; tests, gallery |
| 6 | web `test/spacing.test.ts` | web `src/style/` |
| 7 | `docs/checks/<date>-new-layout-and-activity.md` | `README.md`, `docs/diagrams/` |

---

### Task 1: The log reaches pages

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

### Task 2: The dock, the header and the field's place

**Interfaces — Produces:**
- `Dock({ connection, view, copy })` in `dock.tsx`, above 860 pixels, and `PhoneHeader` with the same props in `phone-header.tsx`, at 860 pixels and below. Both use the same **Invite** and **End room** dialogs. `top-bar.tsx` goes.
- `RoomName({ view })` in `room-name.tsx`, first on the song's side above 860 pixels: "Room" and the code.
- Only the parts for the present width are in the page, never both, so that no name or dialog exists twice.
- `IconName` gains `"dots" | "queue" | "chat"`, drawn as in the mockup.

Behaviour:

- The page is as high as the window (`100dvh`). Laptop: the song's side and the open tab each keep their own height, and only the tab scrolls. Phone: the part between the header and the field scrolls.
- On phones the field is the last row of the page and not `position: fixed`, because iOS lets fixed bars drift after the keyboard closes. It keeps clear of the phone's own bar with `safe-area-inset-bottom`.
- The dock is 64 pixels wide, opens to 212 after 120 milliseconds under a mouse, and closes when the mouse leaves. With the keyboard's focus inside it is open. It lies over the page.
- The menu opens with a press, moves the focus to its first item, and closes with Escape, a press outside or a choice. After Escape the focus returns to the dots. It is a plain list of buttons with `aria-expanded` on the dots.
- Results: at the field's exact width, downwards on a laptop, upwards on a phone with the best match still first at the top. A vote on a phone stands above the field, and is away while results are open.
- Controls: three columns with pause in the middle. Nothing moves when the sound or skip opens.
- Sound above 1180 pixels: a 64 pixel round icon that opens to the left, to the width of its column and at most 230 pixels, after 120 milliseconds under a mouse or with the keyboard's focus. On a touch screen a tap opens it and a tap elsewhere closes it. It stays open while the slider is being dragged, also when the mouse leaves it.
- Sound at 1180 pixels and below: a press opens the slider over all three columns; a press elsewhere or Escape closes it, and the focus returns to the icon if it was inside.
- Warnings are a strip above both halves, and the picture gets smaller for them. The song's side never cuts off a control at 1280 by 600.

- [ ] **Step 1: Write the failing tests**

```tsx
// room.test.tsx
test("a laptop has the dock with Home, Invite and, for the owner, End room", async () => {});
test("a phone has the same in the menu, and a guest no End room", async () => {});
test("the menu closes with Escape, a press outside and a choice, and the focus is kept", async () => {});
test("the room is named once on the page, at both sizes, with and without a song", async () => {});
test("the sound opens with a press where there is little room, sends the volume once, and closes", async () => {});
test("on a laptop the slider can be reached and changed with the keyboard alone", async () => {});
test("turning a tablet changes the parts and keeps the text in the field", async () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: every present Room scene in the new layout, dock open, menu open, sound open. Look at each at 1366 by 768, 1000 by 700, 1280 by 600, 1920 by 1080, 390 and 360 wide, light and dark.
- [ ] **Step 5: Commit** `feat: arrange the room page again`.

### Task 3: The tabs with the record

**Interfaces — Produces:**
- `RoomTabs` in `room-tabs.tsx`, above 860 pixels only: a `tablist` named "Queue and activity", two tabs, and the panel of the open one. On phones the queue keeps its heading "Up next".
- `"You have 1 of 5 waiting"` stands at the right of the tabs while Queue is open.
- Until Task 4 the Activity panel is empty. Tasks 2 to 5 are merged together, so nobody meets it.

Behaviour:

- Arrow keys, Home and End choose a tab, and only the open tab is in the tab order. The record is hidden from screen readers.
- The record moves with `transform` only. It turns by the distance it rolls, and aims again after the letters have changed their width. It turns slowly while a song plays, and rests while paused, starting, stopped or offline. Without a song it has a plain middle.
- With reduced motion it is at the chosen tab at once and never turns.
- While results are open the tabs are set aside with the queue.
- The queue keeps its place when someone goes to Activity and back.

- [ ] **Step 1: Write the failing tests**

```tsx
// room.test.tsx
test("the tabs change what is shown, by press and by arrow keys", async () => {});
test("the tabs cannot be used while results are open", async () => {});
test("the record turns only while a song plays", async () => {});
test("a phone shows the queue without tabs", async () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: both tabs, playing, paused, no song. Look at each at 1366 by 768, light and dark, and watch the record roll in Chrome, Firefox and WebKit.
- [ ] **Step 5: Commit** `feat: choose between queue and activity`.

### Task 4: Activity as a chat

**Interfaces — Consumes:** `log`, `activity` and `read-activity` of Task 1.

**Interfaces — Produces:**
- `ActivityLog` in `activity-log.ts`: what the page knows of the log. `RoomState.activity: { readonly lines: readonly LogLine[]; readonly hasOlder: boolean; readonly isAsking: boolean }`, oldest first.
- `RoomConnection.readOlder(): void`, not sent again while unanswered, and not repeated after a lost connection.
- `Chat({ connection })` in `chat.tsx`: **Show older** and the lines, in their own scrolling area. Task 5 uses it too.
- The chat is the panel of the Activity tab from Task 3, above 860 pixels only.
- `wordsOf(line: LogLine): { readonly words: string; readonly title: string | null }` in `log-words.ts`.

How lines are joined, by `cursor`:

- Each cursor is shown once. Live lines that came before the first `activity` are kept.
- The first `activity` of a connection joins what the page has if they touch or overlap. If lines are missing between them, it replaces the older ones.
- An answer to `read-activity` counts only if its `before` is the oldest line the page has.
- At most 500 lines are kept; the oldest go first.

Behaviour:

- The chat fills the tab's height. A page starts on the Queue tab.
- The tab's dot appears when a line by another person arrives, counted from when the page opened, and goes when the tab is chosen. Songs that start and the reader's own actions make none, or it would always be there. The tab's name is then "Activity, something new".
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
test("the tab's dot shows for what others do, not for the reader or a song that starts", async () => {});
test("older lines come on request, once for a quick double press", async () => {});
test("when nothing older is left the focus stays in the chat", async () => {});

// contrast.test.ts
test("bubbles, the lines between them and the circles are readable in every colour", () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run activity-log room.test contrast.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: every kind of line for owner and guest, one line, long names and titles. Look at each at 1366 by 768, light and dark.
- [ ] **Step 5: Commit** `feat: show what happened in the room`.

### Task 5: The drawer on phones

**Interfaces — Consumes:** `Chat` and `RoomState.activity` of Task 4.

**Interfaces — Produces:**
- `ActivityDrawer({ connection, view })` in `activity-drawer.tsx`, at 860 pixels and below only: the tab and a modal `<dialog>` with the icon, "Activity", **Close** and the chat at full height.
- `usePull` in `use-pull.ts`: follows a finger or mouse on the tab, or on the open drawer, and says whether it opens or closes.

Behaviour:

- The tab is 26 by 76 pixels on the right edge, 27% down the window, beside the song and above the controls, with the `chat` icon. Its name is "Activity", or "Activity, something new".
- The dot follows the same rule as the tab's in Task 4, and goes when the drawer opens.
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
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: the tab with and without its dot over a long queue that is scrolled, the drawer open. Look at each at 390 and 360 wide, light and dark. Over a long queue the tab may cover at most 12 pixels of a button's edge, never its icon.
- [ ] **Step 5: Commit** `feat: pull the activity out on phones`.

### Task 6: One set of gaps

Asked for by the Product Owner on 2027-01-01, while Task 2 was being built. Spec: "Spacing" in section 5 of the page design.

**Interfaces — Produces:** the steps as custom properties `--gap-4`, `--gap-8`, `--gap-12`, `--gap-16`, `--gap-24`, `--gap-32`, `--gap-48` in `theme.css`. Task 2 adds them, and tasks 2 to 5 use them for what they write.

Behaviour:

- Every `gap`, `margin` and `padding` in `apps/web/src/style/` uses a step, 0 or `auto`, on all pages. An exception has a comment that says why.
- Nothing else changes: same order, same parts, same wording. The sizes a brief above names stay as they are.
- Nothing that fits today is cut off afterwards, at every size in the page design.

- [ ] **Step 1: Write the failing test**

```ts
// spacing.test.ts
test("every gap, margin and padding is a step of the scale", () => { /* reads the style sheets; lists file, line and value */ });
```

- [ ] **Step 2: See it fail:** `pnpm vitest run spacing`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See it pass:** `pnpm fix && pnpm check`, exit code 0. Pictures of every gallery scene before and after, side by side, at every size, light and dark.
- [ ] **Step 5: Commit** `feat: space the pages from one scale`.

### Task 7: Check it for real

- [ ] **Step 1: By hand, locally,** in Chrome, Firefox and WebKit, at every size in the page design: each Room state in the new layout, compared with the mockup. Activity open while another person uses the room, and with a page that loses its connection and returns. The drawer by touch: tap, pull, half a pull, swipe away, scroll. Once with only a keyboard, once with reduced motion. Light and dark.
- [ ] **Step 2: Cost.** From the rows that one page opening reads and writes locally, work out a party's share again, as in the [early usage check](../../checks/2026-12-31-early-usage.md). Expected: about 70,000 of 250,000 rows read, and no more rows written for an opening than today. Stop and ask if it is over the budget.
- [ ] **Step 3: Diagrams and README.** Say of each diagram whether it still matches, and update those that do not. Commit `docs: describe the new layout and activity`.
- [ ] **Step 4: Fresh review** of the whole branch against the design, then fix what it finds.
- [ ] **Step 5: Pull request into `dev`.** The Product Owner merges.
- [ ] **Step 6: Deploy,** only when the Product Owner says so. The player is not restarted.
- [ ] **Step 7: With the Product Owner,** on the real address and a real iPhone: type in the field at the bottom, close the keyboard, scroll; use the menu and the sound; pull the activity out. On a laptop: the dock, both tabs, a search from each. Record it in `docs/checks/<date>-new-layout-and-activity.md`, without names or emails.

## Who builds

Task 1 goes to Grok, tasks 2 to 6 to Claude Sonnet. Codex reviews each task. Claude Opus coordinates, commits, and does Task 7. The Product Owner merges and decides on deploying.
