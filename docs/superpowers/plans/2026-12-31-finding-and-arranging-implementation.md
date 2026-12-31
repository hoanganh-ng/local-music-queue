# Finding and Arranging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People find songs by words, remove their waiting songs, and the owner reorders the queue. Buttons lose their text where an icon is enough.

**Architecture:** The room's rules for all of this exist and are tested. This plan adds the messages that reach them, the player's search with `yt-dlp`, and the page controls. Pages keep holding no rules: what may be removed or moved comes from the room's view.

**Tech Stack:** As today. No new dependency.

**Spec:** [Page design](../specs/2026-12-31-page-design.md), section 5 "Less text", section 7 group 1 and section 9, with the [Room mockup](../specs/2026-12-31-page-design/room.html); [room design](../specs/2026-12-28-shared-speaker-room-design.md), sections 7.4 and 7.5. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Begin only after the Product Owner approves this plan and the usage test is recorded. Branch `feature/finding-and-arranging` from `dev`.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, signatures, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- Nothing from groups 2 to 4: no skip, votes, pause, volume, auto queue, activity, QR code, "Use another speaker" or "Unpair", not even switched off.
- Search text never becomes a `yt-dlp` option and never passes through a shell.
- Buttons and fields are at least 44 pixels high. A button that is off uses `aria-disabled`, never `disabled`, so that it keeps the focus.
- One column at 860 pixels and below. Laptop reference 1366 by 768. Phones from 360 pixels wide.
- The `Content-Security-Policy` does not change. No automated test contacts YouTube or any other site.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, commit only the task's files with the message given, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- A search whose first hits are a channel or live streams, as real ones are: only songs that can be added show. (Tasks 1 and 4)
- Fifteen results with the longest Vietnamese titles still fit the cloud's 32 KB message limit; over it, the player's connection would be closed. (Task 1)
- The song under the pointer starts playing just as someone presses remove or an arrow: the page says so, and no other song is touched. (Tasks 2 and 5)
- An arrow pressed twice quickly, or pressed while the connection is lost, moves the song once and never skips a place unseen. (Task 5)
- The row that has the keyboard's focus disappears, because its song starts or someone else removes it: the focus stays in the list. (Task 5)

## File map

| Task | Creates | Changes |
|---|---|---|
| 1 | cloud `src/wanted-song.ts` | core `limits.ts`, `search-songs.ts`, `receive-lookup.ts`; protocol `fields.ts`, `from-page.ts`, `from-player.ts`, `to-player.ts`; cloud `room-pages.ts`, `video-link.ts`; player `yt-dlp.ts`, `cloud-connection.ts`, `main.ts`; web `page-actions.ts`, `panel-words.ts`, `add-song.tsx`, `wording.ts`, `gallery/room-scenes.ts`; their tests |
| 2 | none | protocol `from-page.ts`; cloud `room-pages.ts`; their tests |
| 3 | web `src/opening-button.tsx` | web `icon.tsx`, `add-song.tsx`, `result-row.tsx`, `results-panel.tsx`, `invite.tsx`, `end-room.tsx`, `style/{controls,results,queue}.css`; tests, gallery |
| 4 | none | web `add-song.tsx`, `panel-words.ts`, `wording.ts`; tests, gallery |
| 5 | web `src/{queue-row.tsx,use-kept-focus.ts,ordinal.ts}` | web `page-actions.ts`, `room-connection.ts`, `queue-list.tsx`, `room-contents.tsx`, `result-row.tsx`, `wording.ts`, `style/queue.css`; tests, gallery |
| 6 | `docs/checks/<date>-finding-and-arranging.md` | `README.md`, `docs/diagrams/5-scenarios.*` |

---

### Task 1: Search by words, from message to player

**Interfaces — Produces:**
- `limits.ts`: `SEARCH_TEXT_MAX = 200`, `RESULTS_FROM_PLAYER = 15`.
- `searchSongs` also refuses with `"search-too-long"` when the text has more than `SEARCH_TEXT_MAX` characters (UTF-16 units). The refusal uses no search slot.
- `receiveLookup`: for a search, live videos are dropped before the first 10 are taken. For a link nothing changes, so a pasted live stream still shows and is still refused on adding.
- `FromPage`: `{ type: "find", command, text }` replaces `ask-link`. `text` has 1 to 2048 characters.
- `ToPlayer` `search.text`: 1 to 200 characters, none of them a control character. `FromPlayer` `found.videos`: at most 15. `ToPage` `results.videos` stays at most 10.
- `wantedSong(text: string): { kind: "video"; videoId: VideoId } | { kind: "words"; text: string } | { kind: "not-a-video-link" } | { kind: "nothing" }` in cloud `wanted-song.ts`. Control characters and runs of spaces become one space, and the ends are trimmed. Without a space inside, text that contains `://`, or whose part before the first `/`, `?` or `#` is `youtu.be` or a host of `video-link.ts` in any letter case, is a link. `"nothing"` is answered as `try-again`.
- `searchVideos(run: RunProgram, text: string): Promise<FoundVideo[] | null>` in `yt-dlp.ts`, with exactly these arguments: `--ignore-config`, `--flat-playlist`, `--skip-download`, `--dump-json`, `--`, `ytsearch15:<text>`. The output is one JSON object per line. Lines that are not a video (their `id` is not a video ID), are broken, or repeat an ID are left out. A missing live status means not live. Exit code other than 0 gives null; no lines give `[]`.
- `connect` takes `search: (text: string) => Promise<FoundVideo[] | null>` beside `lookUp`. `find-mix` is still answered with null.
- Web, so that everything still compiles: `RoomConnection.ask(text)` sends `find`; a refusal's action is `"find"`; the page's own check answers `"search-too-long"` in place of `"link-too-long"`, with the words "That is too long. Use fewer words."

- [ ] **Step 1: Write the failing tests**

```ts
// core, search-songs.test.ts
test("a search leaves out live streams and still fills ten places", async () => {
  /* 15 videos, the first 5 live: results are the 10 others, in order */
});
test("a pasted live stream is still shown", async () => { /* resolveLink, one live video: one result */ });
test("a search of 201 characters is refused and uses no slot", async () => {
  /* 200 characters pass; 201 give { ok: false, reason: "search-too-long" }; askedAt is unchanged */
});

// cloud, wanted-song.test.ts
test.each([
  ["  sơn   tùng\n mtp ", { kind: "words", text: "sơn tùng mtp" }],
  ["AC/DC", { kind: "words", text: "AC/DC" }],
  ["youtube.com songs", { kind: "words", text: "youtube.com songs" }],
  ["what is love?", { kind: "words", text: "what is love?" }],
  ["-v --exec x", { kind: "words", text: "-v --exec x" }],
  ["youtu.be/A1b2C3d4E_5", { kind: "video", videoId: "A1b2C3d4E_5" }],
  ["Music.YouTube.com/watch?v=A1b2C3d4E_5", { kind: "video", videoId: "A1b2C3d4E_5" }],
  ["https://example.com/song", { kind: "not-a-video-link" }],
  ["youtube.com/playlist?list=x", { kind: "not-a-video-link" }],
  [" \u0000\n ", { kind: "nothing" }],
])("%j is understood", (text, wanted) => expect(wantedSong(text)).toEqual(wanted));

// player, yt-dlp.test.ts
test("a search passes its words as one argument after --", async () => { /* exact list, for the text "-v --exec x" */ });
test("a channel, a broken line and a repeated video are left out of a search", async () => {
  /* line 1: id "UClyA28-01x4z60eWQ2kiNbA", ie_key "YoutubeTab"; then a video, "{", the same video, another: 2 videos */
});
test("a search result without a live status is not live", async () => { /* live_status null: isLive false; is_live true: isLive true */ });
test("a search that finds nothing is empty, one that fails is null", async () => { /* code 0 and "": []; code 1: null */ });
test("fifteen longest results stay under the cloud's message limit", async () => {
  /* titles and channels of 300 "ắ": the "found" message as UTF-8 is under 32 * 1024 bytes */
});
```

Also: protocol tests for each new bound, just inside and just outside; in `cloud-connection.test.ts`, a `search` is answered with what `search` found, and an answer for another room is not sent, as the existing `resolve` tests do; in `room-connections.test.ts`, `find` with words reaches the player as `search` and its results reach the page, and the existing link tests send `find`.

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run search-songs wanted-song yt-dlp messages cloud-connection room-connections`
Expected: FAIL for the missing names and values.

- [ ] **Step 3: Implement** the interfaces above. `readDump` and the search share how one entry becomes a `FoundVideo`; only the link lookup keeps refusing an entry without any live status.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: find songs by words`.

### Task 2: Messages to remove and move a song

**Interfaces — Produces:** `FromPage` gains `{ type: "remove-song", command, entry }` and `{ type: "move-song", command, entry, toIndex }`, with `toIndex` a whole number from 0. The cloud passes them to `removeSong` and `moveSong` and sends the usual `answer`.

- [ ] **Step 1: Write the failing tests** in `messages.test.ts` (accepts both; refuses `toIndex` of -1, 1.5 and a missing `entry`) and `room-connections.test.ts`:

```ts
test("the owner moves and removes a waiting song, and every page sees the new order", async () => {
  /* three songs waiting; move the third to 0, remove the second; after each, the guest's page has the new view */
});
test("a guest's request to remove someone else's song is refused", async () => { /* refused: "forbidden"; order unchanged */ });
test("a song that has started can no longer be removed", async () => { /* refused: "not-waiting"; it plays on */ });
```

- [ ] **Step 2: See them fail**, run as in Task 1 with `messages room-connections`. Expected: the connection closes as `bad-message`.
- [ ] **Step 3: Implement.** If `onPageMessage` passes its size limit, split by action, not by lines.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: let pages remove and move songs`.

### Task 3: Icons in place of words

**Interfaces — Produces:**
- `IconName` gains `"invite" | "end" | "add" | "done" | "close" | "up" | "down"`, drawn as in the mockup.
- `OpeningButton(props: { icon: IconName; words: string; opener?: preact.RefObject<HTMLButtonElement | null>; onClick: () => void })` in `opening-button.tsx`: `aria-label` is `words`; the visible words are hidden from screen readers.

Look, from the mockup: round, 52 pixels, 64 on the music side. The words open in 0.28 seconds, 0.12 seconds after the mouse arrives, or at once with `:focus-visible`. Under `@media (hover: hover)` only, so a touch does not leave a button open. With reduced motion they appear without sliding. **Invite** and **End room** sit at the right edge and open to the left, so nothing moves under the mouse.

| Button | Becomes |
|---|---|
| Find | The magnifier alone at every width, tooltip and name "Find" until Task 4 |
| Add, Added | A plus, a tick; the names stay "Add <title>" and "Added <title>", tooltips "Add" and "Added" |
| Close, in the results | A cross, name and tooltip "Close" |
| Invite, End room | `OpeningButton`; "Done for today?" goes |

Buttons in dialogs and on Home keep their words. In the results on phones, the row is picture (56 pixels), words, button; the title takes up to two lines.

- [ ] **Step 1: Write the failing tests** in `room.test.tsx`:

```tsx
test("icon buttons keep their names", async () => {
  /* Find, Close, Invite, End room, "Add My Song", then "Added My Song": each found by its name and holding an svg */
});
test("the words of an opening button are not read twice", async () => {
  /* Invite: aria-label "Invite", and its words are inside aria-hidden="true" */
});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test`.
- [ ] **Step 3: Implement**, and adjust existing tests only where they read a button by its text.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Add gallery scenes with **Invite** and **End room** focused.
- [ ] **Step 5: Commit** `feat: show icons in place of words`.

### Task 4: Search on the page

Wording, exact:

| Where | Words |
|---|---|
| Hint in the field | "Search or paste a link" |
| Button name and tooltip | "Search" |
| While asking | "Searching…" |
| No results | "Nothing was found. Live streams are left out." |
| `player-failed` | "The speaker could not search. Try again." |
| `search-again` | "Search again, then add the song." |
| `too-many-lookups` | "Too many searches. Wait a minute." |

The field takes any text, so `inputmode="url"` goes and `enterkeyhint="search"` comes.

- [ ] **Step 1: Write the failing tests** in `room.test.tsx`:

```tsx
test("words are sent as typed and ten results can be added one after another", async () => {
  /* submit "sơn tùng": the action is { type: "find", text: "sơn tùng" }; add the 1st and the 3rd; the panel stays open with both marked "Added" */
});
test("a search without results says that live streams are left out", async () => {});
test("a new search replaces the results of the last one", async () => { /* no title of the first search is left */ });
```

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test`.
- [ ] **Step 3: Implement.** Ten results scroll inside the panel; the page behind does not move.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: ten results, no results, searching.
- [ ] **Step 5: Commit** `feat: search from the page`.

### Task 5: Remove and reorder on the page

**Interfaces — Consumes:** the messages of Task 2, `Icon` names of Task 3.

**Interfaces — Produces:**
- `RoomConnection.remove(entry: string): void` and `.move(entry: string, toIndex: number): void`. While one `move-song` is unanswered another is not sent; the same for `remove-song` of the same entry.
- `Refusal` gains `entry?: string`. `RoomState.arranged: { readonly action: "remove-song" | "move-song"; readonly entry: string } | null`: the last one the room did, until the next action. `dismiss()` clears only refusals about finding and adding.
- `ordinal(place: number): string` moves to `ordinal.ts`.
- `useKeptFocus` in `use-kept-focus.ts`: when the row holding the focus disappears, the focus goes to the same kind of button in the row now at its place, else in the last row, else to the heading "Up next".

Behaviour:
- Remove, a cross named "Remove <title>", on every row with `canRemove`.
- Arrows, "Move <title> up" and "Move <title> down", when the view's actions include `move-song`, more than one song waits, and the song has `addedBy`. The first row's up and the last row's down are off. Remove stands 20 pixels apart from the arrows.
- All of them are off while the connection is lost, and still work while the speaker is offline.
- One lasting `role="status"` under the heading. Heard only: "<title>, now 2nd in line." and "Removed <title>." Shown as well: a refusal, "That song is no longer waiting." for `not-waiting`, "Automatic songs cannot be moved." for `auto-pick`. It goes with the next action.
- On phones, rows with arrows use a 56 pixel picture, so that the title keeps its space.

- [ ] **Step 1: Write the failing tests**

```tsx
// room.test.tsx
test("a guest can remove only what the room says", async () => { /* canRemove on one of two rows: one Remove button, no arrows */ });
test("removing sends the entry, and the focus goes to the next song", async () => {});
test("removing the last song puts the focus on the heading", async () => {});
test("the owner moves a song with the arrows, and the focus stays on the arrow", async () => {
  /* third row, up: { type: "move-song", entry, toIndex: 1 }; the new view and the answer arrive; focus is on the same button; the status says "…, now 2nd in line." */
});
test("a second press before the answer sends nothing", async () => {});
test("the first song cannot go up nor the last down, and a lone song has no arrows", async () => {});
test("an automatic song has no arrows", async () => {});
test("a song that has just started is said to be no longer waiting", async () => { /* refused "not-waiting": shown above the queue, results stay closed */ });
test("the focus stays in the list when someone else removes the row", async () => {});
test("the queue cannot be arranged while the connection is lost", async () => {});

// room-connection.test.ts
test("a move lost with the connection is repeated once with the same command", () => {});
test("closing the results keeps a refusal about the queue", () => {});
```

In "controls that do not work yet are absent", take "Remove", "Search" and "Move" off the list and keep the rest.

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test room-connection.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: owner with four songs, guest with one of their own, a refusal, long titles with arrows at 360 pixels.
- [ ] **Step 5: Commit** `feat: remove and reorder waiting songs`.

### Task 6: Check it for real

- [ ] **Step 1: By hand, locally.** Every new scene at the sizes in section 5 of the page design, light and dark, in Chrome and Firefox. The whole visit with only a keyboard, and with reduced motion. A real search through the player's own `yt-dlp`, with Vietnamese words, a radio search that brings only live streams, and `-v --exec x`.
- [ ] **Step 2: Diagrams.** In `5-scenarios`, `ask-link` becomes `find`. Say whether the others still match.
- [ ] **Step 3: README**, if it says how songs are found. Commit `docs: describe finding and arranging`.
- [ ] **Step 4: Fresh review** of the whole branch against the design, then fix what it finds.
- [ ] **Step 5: Pull request into `dev`.** The Product Owner merges.
- [ ] **Step 6: Deploy**, only when the Product Owner says so: the cloud, then restart the player on the same version. An older player answers every search with a failure, and pages left open must be reloaded.
- [ ] **Step 7: With the Product Owner,** on the real address: search and add from a laptop and a phone, remove an own song, reorder as the owner. Record it in `docs/checks/<date>-finding-and-arranging.md`, without names or emails.

## Who builds

Tasks 1 and 2 go to Grok, tasks 3 to 5 to Claude Sonnet, as in part 1. Claude Opus coordinates, reviews each task, commits, and does Task 6. The Product Owner merges and decides on deploying.
