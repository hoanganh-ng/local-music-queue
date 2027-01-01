# Another Speaker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On Home, a person can move to another speaker or unpair the one they have.

**Architecture:** The use cases `replacePlayer` and `unpairPlayer` exist and are tested. This connects them to two requests, and Home to those requests. A confirmation is the pairing and the open room the person saw; the use cases refuse it once either has changed.

**Tech Stack:** As today. No new dependency.

**Spec:** [Room design](../specs/2026-12-28-shared-speaker-room-design.md) section 7.2; [page design](../specs/2026-12-31-page-design.md) sections 5, 6 (Home) and 7 (group 5), with the [Home mockup](../specs/2026-12-31-page-design/home.html). Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- The Product Owner said go on 2027-01-01, to have this before the installer. Branch `feature/change-speaker` from `dev`. The QR code stays in group 5.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, values, wording and named tests here are fixed. Bodies, private helpers and CSS class names are the builder's.
- Pages and players from before the deploy keep working: fields and requests are only added. `PLAYER_VERSION` stays 1.
- The open room ends only when a right pairing code arrives, or when unpairing is confirmed. A wrong code ends nothing.
- Buttons are at least 44 pixels high. A button that is busy uses `aria-disabled`, never `disabled`. Gaps are steps of the scale.
- No automated test contacts YouTube or any other site.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, and commit only the task's files. The co-author line names the model that wrote the commit.

## Review Focus

- The answer to replacing or unpairing is lost on the way: the page finds out what really happened, and a second try harms nothing. (Task 2)
- A room is started in another tab between the question and the answer: it must not end without having been named. (Both)
- The old speaker is in a room, waiting, or away: in each case it stops the music and shows a pairing code once it is back, and can never act for the owner again. (Task 1)
- The tab is left and returned to while the new code is being typed: the typed text stays. (Task 2)

---

### Task 1: The cloud takes the two requests

**Files:** core `usecases/read-speaker.ts`; cloud `worker.ts`, `room-entry.ts`, `registry-object.ts`; their tests.

**Interfaces — Produces:**
- `readSpeaker` also answers `pairing: PairingId | null`, so `GET /api/speaker` does too.

| Request | Body | Answer |
|---|---|---|
| `POST /api/replace-player` | `{ code, pairing, room }`, `room` may be null | `{}`, or refused: `too-many-attempts` 429; `wrong-code`, `has-player`, `stale-confirmation` 409 |
| `POST /api/unpair-player` | `{ pairing, room }`, `room` may be null | `{}`, or refused: `stale-confirmation` 409 |

**Behaviour:**
- Like `POST /api/pair`: only from our own pages, only signed in, the person and the attempt key never from the body. Another body shape is 400. A code of the wrong shape is `wrong-code`.
- After replacing, the new player is told at once that it is paired, as after pairing.
- The old player stops the music, connects again and shows a pairing code. Its old connections can do nothing for the owner.
- Everyone in the ended room is told that it has ended.

- [ ] **Step 1: Write these tests** in Cloudflare's local runtime, with real sockets:

```ts
test("replacing ends the open room, pairs the new player and sends the old one back to a code", ...);
test("unpairing ends the open room and sends the player back to a code", ...);
test("a player that only waits is replaced and unpaired too", ...);
test("a player that was away learns it when it returns", ...);
test("a wrong code ends nothing and is counted", ...);
test("a room started after the question is not ended", ...); // for both requests
test("one person cannot change another person's pairing", ...);
test("the same request again changes nothing", ...);
```

- [ ] **Step 2: See them fail** for the missing requests.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0.
- [ ] **Step 5: Commit** `feat: replace and unpair a player`.

### Task 2: Home offers both

**Files:** web `api.ts`, `use-home.ts`, `speaker-panel.tsx`, `wording.ts`, a new file for the two questions, `style/home.css`, `gallery/scenes.ts`; `test/home.test.tsx`.

**Consumes:** Task 1's requests. `pairing` is read as missing when an older cloud does not send it; the two buttons are then away.

**Behaviour:**
- **Use another speaker** and **Unpair** stand under the main button whenever a speaker is paired, as in the mockup: ready, offline, looking and room open.
- Each asks first, in the page's own dialog, with **Cancel** and:

| Button | Heading | Words | Goes on with |
|---|---|---|---|
| Use another speaker | Use another speaker? | This ends your open room, if you have one, and disconnects the speaker you use now. | Continue |
| Unpair | Unpair this speaker? | This ends your open room, if you have one. The speaker goes back to showing a pairing code. | Unpair |

- **Continue** sends nothing. The panel becomes the pairing steps, headed "Connect another speaker", with **Keep the speaker I have** to go back. The focus goes to the heading.
- The right code pairs the new speaker: "Player paired.", then the usual panel. A wrong code is explained at the field, and the old speaker and room are still there.
- **Unpair** does it while the dialog stays open and busy, then closes it: "Speaker unpaired.", and the pairing steps.
- `stale-confirmation` is worded "Something has changed. Check it, then try again." The page asks the cloud again and shows how things are now.
- A lost answer: the page asks about the speaker. Another `pairing`, or none, means that it worked.
- The ended room is not offered as "Back to your last room".
- Coming back to the tab while typing the new code keeps the text and the steps.

- [ ] **Step 1: Write these tests:**

```ts
test("another speaker is asked about first, then paired with its code", ...);
test("keeping the speaker sends nothing", ...);
test("a wrong code for another speaker keeps the old one and its room", ...);
test("unpairing is asked about first, then shows the pairing steps", ...);
test("a change made meanwhile is shown, and nothing is lost", ...);
test("a lost answer is looked up", ...); // for both
test("the ended room is not offered again", ...);
test("coming back while typing the new code keeps it", ...);
test("both questions keep and return the focus", ...);
test("without a pairing from the cloud neither is offered", ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement,** with a gallery scene for the new steps, and one with a wrong code.
- [ ] **Step 4: See them pass;** `pnpm fix && pnpm check`, exit code 0. Pictures of Home's paired states, both dialogs and the steps at 1366x768 and 360x740, light and dark, beside the mockup.
- [ ] **Step 5: Commit** `feat: use another speaker, or unpair it`.

### Task 3: Check it for real

- [ ] **Step 1: By hand, locally,** with a real local cloud and two stand-in players: replace during a song with a guest in the room, then unpair, then pair again.
- [ ] **Step 2: Diagrams and documents.** Say of each diagram whether it still matches.
- [ ] **Step 3: Pull request into `dev`.** The Product Owner decides on merging and deploying.
- [ ] **Step 4: With the Product Owner,** on the real address. Record it in `docs/checks/`, without names or emails.

## Who builds

Task 1 goes to Grok, Task 2 to Claude Sonnet. Codex reviews each task; there is no separate review of the whole branch, because Task 2's reviewer sees both **(call)**. Claude Opus coordinates, commits and does Task 3.
