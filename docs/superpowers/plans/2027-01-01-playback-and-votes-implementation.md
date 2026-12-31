# Playback and Votes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guests vote to skip the current song. The owner skips, pauses, resumes and sets the volume from the page.

**Architecture:** The rules, the vote's timing and the player's part exist and are tested. This plan adds the messages that reach them, two facts the room does not tell pages yet, and the controls on the music side. Pages hold no rules: what may be done, how many votes are needed and how a vote ended all come from the room's view.

**Tech Stack:** As today. No new dependency.

**Spec:** [Page design](../specs/2026-12-31-page-design.md), section 5 "Less text", section 7 group 2 and section 9, with the [Room mockup](../specs/2026-12-31-page-design/room.html); [room design](../specs/2026-12-28-shared-speaker-room-design.md), sections 7.4, 7.7, 7.9 and 7.10. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Begin only after the Product Owner approves this plan. Branch `feature/playback-and-votes` from `dev`.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, signatures, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- Nothing from groups 3 and 4: no auto queue switch, activity, QR code, "Use another speaker" or "Unpair", not even switched off.
- `apps/player` and its messages do not change.
- A room that is open during the deploy goes on: what it saved before must still load.
- Buttons and fields are at least 44 pixels high. A button that is off uses `aria-disabled`, never `disabled`, so that it keeps the focus.
- One column at 860 pixels and below. Laptop reference 1366 by 768. Phones from 360 pixels wide.
- The `Content-Security-Policy` does not change. No automated test contacts YouTube or any other site.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, commit only the task's files with the message given, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- A quick second click or a held key on **Skip**, **Pause** or **Vote to skip**: one skip, one pause, one vote. The second press never reaches the next song, or a vote block that has just appeared under the mouse. (Tasks 3 and 4)
- The owner skips while the music is paused, or a vote does: the room stays paused with no current song. The page must say so and offer **Resume**, or the room looks broken. (Task 3)
- A long title on a laptop, where the browser's own bars leave about 650 pixels of height: every control is in view without scrolling. (Tasks 3 and 4)
- The control that has the keyboard's focus disappears, because the vote starts, ends or the song changes: the focus stays on the music side. (Task 4)
- The volume moved with the arrow keys, or on two of the owner's pages: few messages, and the slider never jumps back while it is being moved. (Task 3)

## File map

| Task | Creates | Changes |
|---|---|---|
| 1 | none | core `skip-vote.ts`, `voting.ts`, `room-view.ts`; protocol `to-page.ts`; cloud `room-record-shape.ts`; web and gallery sample views; their tests |
| 2 | none | protocol `from-page.ts`; cloud `room-pages.ts`; their tests |
| 3 | web `src/{owner-controls.tsx,volume.tsx,one-press.ts,playback-line.tsx}` | web `page-actions.ts`, `room-connection.ts`, `current-song.tsx`, `queue-row.tsx`, `room-warnings.tsx`, `icon.tsx`, `wording.ts`, `style/{controls,room}.css`; tests, gallery |
| 4 | web `src/{skip-vote.tsx,use-every-second.ts}`, `style/vote.css` | web `current-song.tsx`, `song-progress.tsx`, `add-song.tsx`, `page-actions.ts`, `room-connection.ts`, `owner-controls.tsx`, `playback-line.tsx`, `style/{room,theme}.css`; tests, gallery |
| 5 | `docs/checks/<date>-playback-and-votes.md` | `README.md`, `docs/diagrams/` |

---

### Task 1: What the room tells about votes

**Interfaces — Produces:**
- `SkipVote.skipsNeeded: number`, a getter, from the guests counted so far. The exported function `skipsNeeded(guestCount)` stays.
- `VotingSnapshot` gains `keptTotals?: VoteTotals | null`. It is set together with `keptPlayId`. Missing in older saved rooms, which means null.
- `Voting.keptTotals(playId: PlayId): VoteTotals | null`: only for the play that was kept.
- `VoteView` gains `skipsNeeded: number`, so the Big screen's view has it too.
- `RoomView` gains `kept: VoteTotals | null`: the vote that kept the current song.
- `ToPage`'s room view has both, `skipsNeeded` as a whole number from 0.

- [ ] **Step 1: Write the failing tests**

```ts
// core, voting.test.ts
test("the totals of a kept play survive saving, and belong to that play only", () => {
  /* 1 skip, 3 keep, time over: keptTotals(play) is { skip: 1, keep: 3 }, also after restore; null for another play */
});
test("a vote saved before totals were kept still loads", () => { /* no keptTotals: null, and "already-kept" as before */ });

// core, open-vote.test.ts
test("the view says how many skip votes are needed, and more when guests arrive", async () => {
  /* 5 guests: 2; 11 guests: 3 */
});
test("the view of a kept song has the totals until the next song", async () => {});

// cloud, objects.test.ts
test("a room saved before this version opens again", async () => { /* a record without keptTotals loads */ });
```

- [ ] **Step 2: See them fail:** `pnpm vitest run voting open-vote objects`. Expected: FAIL for the missing names.
- [ ] **Step 3: Implement.** Add both fields to the sample views in web tests and the gallery.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: tell pages how a skip vote stands`.

### Task 2: Messages for playback and votes

**Interfaces — Produces:** `FromPage` gains these, each with `command`. `play` is the play the page shows, so that a late press cannot act on the next song.

| Message | Fields | Use case |
|---|---|---|
| `skip-song` | `play` | `skipSong` |
| `pause-room`, `resume-room` | `play`, or null for no current song | `pauseRoom`, `resumeRoom` |
| `set-volume` | `percent`, a whole number from 0 to 100 | `setVolume` |
| `open-vote` | `play` | `openVote` |
| `cast-vote` | `play`, `choice`: `"skip"` or `"keep"` | `castVote` |

The cloud sends the usual `answer`.

- [ ] **Step 1: Write the failing tests** in `messages.test.ts` (accepts each; refuses `percent` of -1, 101 and 0.5, a `choice` of `"stop"`, a missing `play`, and null for `play` where it is not allowed) and `room-connections.test.ts`:

```ts
test("the owner pauses, resumes, sets the volume and skips, and the player is told each time", async () => {
  /* the player's "playback" messages: isPaused true, false, volume 40, then the next play */
});
test("a guest opens a vote, a second guest joins it, and the song is skipped at once", async () => {
  /* 2 guests, both skip: the majority; every page has the next song and no vote */
});
test("a vote that nobody joins ends by the room's own alarm, and pages see the song was kept", async () => {
  /* run the alarm after the deadline: vote null, kept { skip: 1, keep: 0 } */
});
test("a guest is refused the owner's controls, and the owner a vote", async () => { /* "forbidden", nothing changes */ });
test("a skip for the song before changes nothing", async () => { /* refused: "stale-play" */ });
```

- [ ] **Step 2: See them fail:** `pnpm vitest run messages room-connections`. Expected: the connection closes as `bad-message`.
- [ ] **Step 3: Implement.** `onPageMessage` is near its size limit: split it by purpose, the queue's messages from playback's and votes'.
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: let pages control playback and vote`.

### Task 3: The owner's controls

**Interfaces — Consumes:** the messages of Task 2.

**Interfaces — Produces:**
- `RoomConnection.skip(play: string)`, `.pause(play: string | null)`, `.resume(play: string | null)`, `.setVolume(percent: number)`, all `void`. While a `skip-song`, or either of `pause-room` and `resume-room`, is unanswered, another is not sent. A new `set-volume` takes the place of an unanswered one, so only the newest is repeated after a lost connection.
- `onePress(press: () => void): { onClick; onKeyDown }` in `one-press.ts`: the rule that `queue-row.tsx` has now, ignoring the later clicks of a quick series and a held Enter or Space. The queue's buttons use it too.
- `PlaybackLine({ connection, view })` in `playback-line.tsx`: one lasting `role="status"` on the music side. It shows a refusal of any message of Task 2, until the next action.
- `IconName` gains `"play" | "pause" | "skip" | "sound"`, drawn as in the mockup.
- Icon-only buttons have their name as `aria-label` and as tooltip.

Behaviour, for whoever has `control-playback` and `skip-directly`:

| Situation | Controls |
|---|---|
| A current song | **Pause** or **Resume**, icon only, 88 pixels, 64 on phones. **Skip**, an `OpeningButton` of 64 pixels, 52 on phones. Volume with its icon and the name "Volume" |
| Paused, no current song | **Resume**, the same button |
| Stopped after failures | **Resume**, the same button |
| Nothing playing, not paused | None |

- All are off while the connection is lost, and still work while the speaker is offline: the room keeps the wish for the speaker.
- The volume is sent 0.3 seconds after the slider's last `change` event. A mouse causes that event only when it lets go; arrow keys cause one per step. The slider shows the person's own value from the first move until that value is answered, and the room's value otherwise.
- Paused with a current song, the picture is grey and dim, as in the mockup.
- Guests see that the music is paused, and no controls.
- At 1366 by 650 every control is in view without scrolling, also with the longest title and a warning strip. The title may take two lines instead of three, and the picture may shrink.

Wording, exact:

| Where | Words |
|---|---|
| Paused, no current song, heading | "The music is paused" |
| Under it, or under "The music has stopped", songs waiting | Owner: "Resume starts the next waiting song." Guest: "The owner can start it again." |
| The same, nothing waiting | Owner: "Resume, and whatever is added plays right away." Guest: "The owner can start it again." |
| Strip after 3 failures, owner | "Check the player on the speaker's computer, then resume. Waiting songs are kept." |
| `stale-play` | "That song is already over." |
| `nothing-playing` | "Nothing is playing." |
| `already-paused`, `not-paused` | "The music is already paused.", "The music is already playing." |
| `out-of-range` | "Something went wrong. Try again." |

- [ ] **Step 1: Write the failing tests**

```tsx
// room.test.tsx
test("the owner pauses and resumes, naming the play on the page", async () => {
  /* Pause sends { type: "pause-room", play: "play-1" }; the paused view gives the same button the name "Resume", still with the focus */
});
test("a quick second click or a held key on Skip skips one song", async () => {
  /* click detail 1, the next song's view arrives, click detail 2; then the same with key repeats: one skip-song each time */
});
test("a skip while paused leaves the music paused, and Resume is offered", async () => {
  /* current null, pausedBecause "owner", one waiting: the heading and words above; Resume sends play: null */
});
test("after three failures the owner can resume", async () => {});
test("a guest sees that the music is paused and has no controls", async () => {});
test("the volume is sent once after the slider rests, and does not jump back meanwhile", async () => {
  /* change to 60, 55, 50 within 0.3 s, a view with volume 70 arrives: slider at 50, one set-volume with 50 */
});
test("a volume changed on another page moves the slider", async () => {});
test("a refused skip is said on the music side, and the results stay closed", async () => { /* "stale-play" */ });
test("playback cannot be controlled while the connection is lost", async () => {});

// room-connection.test.ts
test("after a lost connection only the newest volume is repeated", () => {});
```

In "controls that do not work yet are absent", take "Skip" and "Pause" off the list and look only for the switch, not the slider.

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test room-connection.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: owner playing, paused, paused with no current song, a refused skip, long title with a warning strip, **Skip** in focus; guest paused. Look at each at 1366 by 650 and 768, 390 and 360 wide.
- [ ] **Step 5: Commit** `feat: control playback from the page`.

### Task 4: The skip vote

**Interfaces — Consumes:** `skipsNeeded` and `kept` of Task 1, the messages of Task 2, `onePress` and `PlaybackLine` of Task 3.

**Interfaces — Produces:**
- `RoomConnection.openVote(play: string): void`, not sent again while unanswered, and `.castVote(play: string, choice: "skip" | "keep"): void`, which replaces an unanswered ballot.
- `IconName` gains `"against" | "favour"`, the thumb down and the thumb up, drawn as in the mockup.
- `useEverySecond(environment, isWanted)` moves to `use-every-second.ts`, for the progress bar and the countdown.

Behaviour:

| Situation | A guest sees | The owner sees |
|---|---|---|
| No vote, voting possible | **Vote to skip**, an `OpeningButton` with the thumb down, 64 pixels, 52 on phones | Their controls |
| Vote running | The vote with **Skip** (thumb down) and **Keep** (thumb up) as buttons, each an icon and its count, without words; the own choice has a tick and a border | The vote with the same blocks, not as buttons. **Skip** becomes **Skip now** |
| Song kept (`kept`) | The line below, no button | The same line |
| `voteBlocked` is `too-few-guests` | A note | Nothing |

- While a vote runs the current song shrinks, as in the mockup. The blocks grow with their votes, and the smaller one stays easy to press at 360 pixels.
- The countdown uses the cloud's time, as the progress bar does. It stops at 0 and waits for the room, which alone ends the vote.
- Pressing the choice already made sends nothing. The other one changes the vote.
- On phones the vote stays at the bottom of the screen, above the results panel if that is open, and the queue can still be scrolled to its end.
- Pressing **Skip** or **Keep** does not close the results. Every other press outside the panel still does.
- The focus: from **Vote to skip** to the own block when the vote opens; when a focused control of the music side disappears and nothing takes its place, to the song's title.
- Said once to screen readers: that a vote has started, and how it ended if the song was kept. Not every vote or second.
- With reduced motion, blocks change size and the song shrinks without sliding.

Wording, exact:

| Where | Words |
|---|---|
| Heading of the vote | Guest: "Skip this song?" Owner: "Guests are voting" |
| Under the blocks | "Skips with 3 votes and a lead.", with the room's number |
| Name of a block, for screen readers | "Skip, 3 votes", "Keep, 1 vote"; tooltips "Skip" and "Keep" |
| Song kept, seen | "Kept", a thumb up with its count, a thumb down with its count |
| Song kept, heard | "The room kept this song: 1 skip, 3 keep." |
| Too few guests | "Too few guests to vote. Ask the owner to skip." |
| `vote-running` | "Someone else started a vote. Choose below." |
| `opened-recently` | "You started a vote a few minutes ago. Wait a little." |
| `already-kept` | "The room has already kept this song." |
| `too-few-guests` | "Too few guests to vote. Ask the owner to skip." |
| `no-vote`, `vote-closed` | "The vote is over." |

- [ ] **Step 1: Write the failing tests**

```tsx
// room.test.tsx
test("a guest starts a vote, sees their own choice and changes it", async () => {
  /* open-vote with the play; the view with mine "skip": Skip is aria-pressed and has the focus; Keep sends cast-vote "keep" */
});
test("a quick second click on Vote to skip casts no other vote", async () => { /* detail 2 on Keep sends nothing */ });
test("the countdown follows the cloud's clock and stops at 0", async () => { /* this computer's clock is 5 minutes wrong */ });
test("the owner sees the vote without voting, and can skip now", async () => {});
test("a kept song says so with its totals, and offers no other vote", async () => {});
test("with too few guests the page says to ask the owner", async () => {});
test("voting leaves the results open", async () => { /* a press on Keep: panel open; a press on the song's title: closed */ });
test("when the vote ends the focus goes to the song's title", async () => {});
test("a vote is announced once, not at every ballot", async () => {});
test("someone else's vote that came first is explained", async () => { /* refused "vote-running" */ });

// contrast.test.ts
test("the vote's two blocks are readable in every colour", () => { /* every hue, strength 0 to the cap: at least 4.5 to 1 */ });

// room.test.tsx
test("the vote's icons are named for screen readers", async () => { /* "Skip, 3 votes" and "Keep, 1 vote", each holding an svg and no visible words */ });
```

- [ ] **Step 2: See them fail:** `pnpm vitest run room.test contrast.test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass:** `pnpm fix && pnpm check`, exit code 0. Gallery scenes: vote for guest and owner, vote with results open, song kept, too few guests, a vote on a long title. Look at each at 1366 by 650 and 768, 390 and 360 wide.
- [ ] **Step 5: Commit** `feat: vote to skip a song`.

### Task 5: Check it for real

- [ ] **Step 1: By hand, locally,** with a second, real player. Every new scene at the sizes in section 5 of the page design, light and dark, in Chrome and Firefox, and in WebKit at phone size. An owner and two guests: pause, resume after some minutes, volume by mouse and keys, skip, skip while paused, a vote that skips, one that keeps, one cut short by the song's end, and one while the results are open. Once with only a keyboard and once with reduced motion. Hear or measure that pause and volume reach the sound.
- [ ] **Step 2: Diagrams and README.** Say of each diagram whether it still matches, and update those that do not. Commit `docs: describe playback and votes`.
- [ ] **Step 3: Fresh review** of the whole branch against the design, then fix what it finds.
- [ ] **Step 4: Pull request into `dev`.** The Product Owner merges.
- [ ] **Step 5: Deploy**, only when the Product Owner says so. The player does not change, so it is not restarted. Pages left open keep working and show the new controls after a reload.
- [ ] **Step 6: With the Product Owner,** on the real address: pause, resume, volume and skip as the owner; a vote needs two guest accounts. Record it in `docs/checks/<date>-playback-and-votes.md`, without names or emails.

## Who builds

Tasks 1 and 2 go to Grok, tasks 3 and 4 to Claude Sonnet, as in group 1. Claude Opus coordinates, reviews each task, commits, and does Task 5. The Product Owner merges and decides on deploying.
