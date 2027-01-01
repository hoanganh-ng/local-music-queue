# Music Without People Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When nobody has a song waiting, the music goes on with similar songs. The owner can switch that off.

**Architecture:** The rules for auto queue exist and are tested, and the room already asks the player for similar songs. The player still answers with nothing. This plan makes the player answer and adds the line at the end of the queue. Pages hold no rules: the room says what comes after the queue.

**Tech Stack:** As today. No new dependency.

**Spec:** [Page design](../specs/2026-12-31-page-design.md), section 5 "Less text", section 7 group 3 and section 9, with the [Room mockup](../specs/2026-12-31-page-design/room.html), states "Auto pick next", "Auto queue off", "No similar song found" and "Auto queue resting"; the mockup shows the layout of group 4, so take only the line at the end of the queue from it; [room design](../specs/2026-12-28-shared-speaker-room-design.md), sections 7.5, 7.6 and 9. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Approved by the Product Owner on 2027-01-01. Branch `feature/music-without-people` from `dev`.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, signatures, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- Nothing from the groups after this one, and nothing from "Kept for a later round" in the page design.
- A room that is open during the deploy goes on: what it saved before must still load. `PLAYER_VERSION` stays 1, because a player from before still works; it only finds no similar songs.
- Pages left open during the deploy keep working: fields and messages are only added, never removed or renamed.
- The cloud is deployed before the player is restarted. The cloud of today closes the connection at an answer with more than 15 songs.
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
- Picking fails: the page must not promise similar songs that will not come. (Task 2)
- The queue changes all the time while the owner is on the switch: a quick second press does not switch it back, and the focus stays. (Task 3)

## File map

| Task | Creates | Changes |
|---|---|---|
| 1 | none | core `limits.ts`; protocol `fields.ts`; player `yt-dlp.ts`, `cloud-connection.ts`, `main.ts`; their tests |
| 2 | none | core `room-view.ts`; protocol `to-page.ts`, `from-page.ts`; cloud `room-pages.ts`; web and gallery sample views; their tests |
| 3 | web `src/queue-end.tsx`, `style/queue-end.css` | web `page-actions.ts`, `room-connection.ts`, `queue-list.tsx`, `icon.tsx`; tests, gallery |
| 4 | `docs/checks/<date>-music-without-people.md` | `README.md`, `docs/diagrams/` |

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
| A pick is asked for, or a seed is not tried yet | `similar-songs` |
| A person's song is waiting, or playing but not started, and was never skipped, failed or already tried: it will be a seed with a turn | `similar-songs` |
| No seed | `needs-a-song` |
| Otherwise: every seed was tried | `nothing-found` |

(This table was corrected after Task 5 and its review. A song that was skipped before never becomes a seed, so it promises nothing.)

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

### Task 3: The end of the queue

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

### Task 5: Try the other songs before going quiet

Added on 2027-01-01 after the first try with real YouTube, and built before the rest of Task 4. A 19 second clip without similar songs silenced the room, although other songs had plenty. The Product Owner changed the rule in the room design, 7.6.

**Files:** core `auto-queue.ts`, `play-history.ts`, `room.ts`, `room-work.ts`, `receive-lookup.ts`, `room-view.ts`; cloud `room-record-shape.ts`; their tests.

**Interfaces — Produces:**
- `AutoQueueSnapshot.triedSeeds?: readonly VideoId[]`: the seeds asked for since a pick last worked or a person last added a song. Rooms saved before lack it, which means none, as with `positionAtLoss`.
- `PlayHistory.takeSeed(tried: readonly VideoId[]): VideoId | null` gives the next seed in turn that is not among them, and null if there is none. Asking for a pick adds its seed to the tried ones.
- `Room.autoPickFailed(id: EntryId): void`, for an answer with nothing suitable, a failed lookup and one that is overdue. It does nothing for any other `id` than the pick asked for last. The pick is forgotten. Off or resting, its seed also counts as not tried.
- The room wants a pick only while there is a seed it has not tried. So a failure leads to the next seed in the same event, the room is quiet when all are tried, and a person's song that starts only then still gets its turn: the room asks for a pick before that song has started and become a seed.
- The tried seeds are cleared when a pick is accepted and when a person adds a song.

`afterQueue`: picking has failed when there are seeds and all are tried, and no lookup is left. For rooms saved before, a pick that is still asked for without a lookup also means failed. A person's song that has not started counts like a waiting one, so the page does not show `nothing-found` for a moment before that song gets its turn.

- [ ] **Step 1: Write the failing tests**

```ts
// core, switch-auto-queue.test.ts
test.each(fruitless)("after a mix that is %s the next song is tried, and then its pick plays on", async () => {
  /* two seeds: one new find-mix with the other seed; its answer is picked; the view says similar-songs throughout */
});
test("the room goes quiet only when every song has been tried once", async () => {
  /* three seeds: three find-mix with three different seeds, then none; nothing-found only after the third */
});
test("a song that starts after all others failed still gets its turn", async () => {
  /* "one" plays and its mix fails; "two" is added and "one" skipped over by its end: the mix for "one" fails again before "two" has started; the view stays similar-songs; "two" starts: one find-mix with "two" */
});
test("a sixth person's song gets its turn when it starts while a mix is on its way", async () => {});
test("a pick that works starts the count again", async () => {
  /* two seeds: fail, pick, play it; then fail, and the other seed is asked again */
});
test("a person's song starts the count again", async () => {});
test("switching off and on while a mix is on its way asks again", async () => {
  /* answered while off, and overdue while off: one new find-mix once on, for one seed too */
});

// cloud, where saved records are checked
test("a room saved before tried songs were kept still loads", async () => {});
```

- [ ] **Step 2: See them fail:** `pnpm vitest run switch-auto-queue` and the cloud's test of saved records.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: try other songs before the music stops`.

### Task 6: What the review found

**Files:** core `after-queue.ts` (new), `auto-queue.ts`, `play-history.ts`, `room.ts`, `room-view.ts`, `room-work.ts`; player `cloud-connection.ts`; cloud `objects.test.ts`; their tests.

**Interfaces — Produces:**
- `afterQueue(autoQueue: AutoQueueSnapshot, playback: PlaybackSnapshot): AfterQueue` in the domain file `after-queue.ts`, by the table in Task 2. `RoomView.afterQueue` uses it and its type. "A seed that is not tried yet" is decided in one place, for the view and for `wantsAutoPick`.
- `askedPick` is set only while its lookup exists. A room saved before may name a pick without a lookup: it is forgotten when the room next does anything, so the room asks again. The special case for it in `room-view.ts` goes.
- While the speaker is away, `autoPickFailed` counts nothing, as while off or resting. When the speaker comes back, no seed counts as tried, and a mix still on its way is waited for; if it then stays without an answer, its seed may be asked again.
- The player looks for one mix at a time. A request that arrives meanwhile waits, and a newer one takes its place. What it replaces is not answered, because the room has already forgotten it.

- [ ] **Step 1: Write the failing tests**

```ts
// core, after-queue.test.ts: one test.each over the table, with a skipped song added again (waiting, starting, started) and an auto song playing without seeds

// core, switch-auto-queue.test.ts
test("a speaker that is lost in the middle of a lookup does not silence the room", async () => {
  /* one seed; lost, 15 s pass, the view stays similar-songs; back: one new find-mix, its answer is picked */
});
test("a speaker that comes back before the lookup is overdue, without its answer, is asked again", async () => {});
test("when the speaker comes back, a room that had gone quiet looks again", async () => {});
test("a room saved with a pick nobody looks for asks again", async () => {});

// player, cloud-connection.test.ts
test("one mix is looked for at a time, and the newest waiting one comes next", async () => {
  /* three requests while the first runs: two searches in all, the first and the third, both answered */
});

// cloud, objects.test.ts
test("a room keeps its tried songs when it is unloaded", async () => {});
```

"an old room whose asked pick has no lookup still says nothing-found" (Task 5) is replaced by "a room saved with a pick nobody looks for asks again": the rule it held is the one this task changes.

"a room saved before tried songs were kept still loads" must begin with a room that has tried songs, or it proves nothing.

- [ ] **Step 2: See them fail.** **Step 3: Implement.** **Step 4:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `fix: keep looking for similar songs when the speaker returns`.

### Task 4: Check it for real

- [ ] **Step 1: By hand, locally,** with a second, real player and real YouTube. One song, then nobody: at least 5 auto songs in a row, skipping ahead. A person's song replaces the waiting pick, and not the playing one. Remove a pick: another comes. Switch off and on. A song without a mix: the page says none was found. In Chrome, Firefox and WebKit at phone size, with a page that loses its connection and returns. Once with only a keyboard. Light and dark.
- [ ] **Step 2: Diagrams and README.** Say of each diagram whether it still matches, and update those that do not. Commit `docs: describe auto queue`.
- [ ] **Step 3: Fresh review** of the whole branch against the design, then fix what it finds.
- [ ] **Step 4: Pull request into `dev`.** The Product Owner merges.
- [ ] **Step 5: Deploy,** only when the Product Owner says so: the cloud first, then restart the player. The current song stops for a few seconds and goes on from about the same place.
- [ ] **Step 6: With the Product Owner,** on the real address: let the queue run out and hear what follows, and switch it off and on. Record it in `docs/checks/<date>-music-without-people.md`, without names or emails.

## Known limits

- If YouTube answers for none of the last 5 songs people added, the room is quiet until someone adds a song, as the room design says (7.6). The page says so. Look at it again after some weeks of real use.
- After 3 hours without anyone opening or using a page, auto queue rests (7.6). Opening a page wakes it.

## Who builds

Tasks 1, 2, 5 and 6 go to Grok, Task 3 to Claude Sonnet, as in group 2. Claude Opus coordinates, reviews each task, commits, and does Task 4. The Product Owner merges and decides on deploying.
