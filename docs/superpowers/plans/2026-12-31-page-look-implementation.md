# Mueue Page Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Home and Room pages get the approved Mueue look, for everything that works today.

**Architecture:** The cloud tells pages four small things more. Decisions in the pages (colour, progress, results panel, last room) are plain tested functions and classes; components only draw. The style is plain CSS linked from `index.html`, driven by two custom properties, `--h` and `--c`, that come from the current song's picture.

**Tech Stack:** As today: TypeScript strict, Preact 11.3, Valibot, Vite 8, Vitest 5, happy-dom. New, web only: `@fontsource-variable/bricolage-grotesque` 5.3.2 and `@fontsource-variable/nunito-sans` 5.3.1.

**Spec:** [Page design](../specs/2026-12-31-page-design.md), sections 5, 6 and 9, with the [Home](../specs/2026-12-31-page-design/home.html) and [Room](../specs/2026-12-31-page-design/room.html) mockups. Read [AGENTS.md](../../../AGENTS.md) and its reading list first.

## Global Constraints

- Begin only after the Product Owner approves this plan. Branch `feature/page-look` from `dev`, once the page design and this plan are merged there.
- [Architecture](../../ARCHITECTURE.md), [conventions](../../CONVENTIONS.md) and [testing](../../TESTING.md) apply as written. If a step contradicts the design, a rule or the code, stop and ask.
- Names, signatures, values and named tests here are fixed. Bodies, private helpers and class names in CSS are the builder's.
- Wording comes from the mockups, except where the page design or this plan gives other words. Where they differ, the page design wins over the mockup.
- Copy the look, not the code: no `innerHTML`, no sample songs, no review bar.
- Only what works today. No button, switch or line for search by words, remove, reorder, skip, votes, pause, volume, auto queue, activity, QR code, "Use another speaker" or "Unpair", not even switched off.
- The product is called **Mueue** on pages. The web address, repository, Worker and packages keep their names.
- One column at 860 pixels and below. Laptop reference 1366 by 768. Phones from 360 pixels wide.
- Buttons and fields are at least 44 pixels high. Icon-only buttons have an `aria-label`.
- `Content-Security-Policy` is exactly `default-src 'self'; img-src 'self' https://i.ytimg.com; frame-ancestors 'none'`. So: no inline `<style>`, no `style="…"` in HTML, no `data:` address, nothing from Google Fonts. Setting `element.style` from script is allowed.
- No automated test loads anything from YouTube or any other site.
- Every task: write its tests, see them fail for the missing behaviour, implement, see them pass, run `pnpm fix && pnpm check`, commit only the task's files with the message given, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

- An owner ends the room and lands on Home: their player needs a moment to reconnect, so Home must not claim at once that the speaker is offline. (Task 4)
- The connection drops and returns while results are open: the room sends the results again, and a song already added must not offer **Add** once more. (Task 3)
- An ordinary browser is mistaken for a chat app's browser: the person can still sign in. (Task 5)
- A very long title without spaces, in Vietnamese or with an emoji, stays inside its card and does not widen the page on a phone. (Task 6)
- A link typed or copied without `https://` works, because the field no longer insists on a full address. (Task 1)

## File map

| Task | Creates | Changes |
|---|---|---|
| 1 | core use case `read-speaker.ts` | `room-view.ts`; protocol `to-page.ts`; cloud `registry-object.ts`, `room-pages.ts`, `video-link.ts`; web `api.ts`, `home-page.tsx`; their tests |
| 2 | web `src/style/{main,theme,controls}.css`, `src/{logo,icon,sleeves,song-picture}.tsx`, `src/song-colour.ts`, `src/use-song-colour.ts`, `public/icon.svg` | `index.html`, `package.json`, `public/_headers`, `environment.ts`, `main.tsx` |
| 3 | web `src/progress.ts` | `page-actions.ts`, `room-connection.ts`, `remembered-rooms.ts` |
| 4 | web `src/{join-panel,speaker-panel,code-form}.tsx`, `src/use-home.ts`, `src/style/home.css`, `gallery/`, `test/tab.tsx`, `test/home.test.tsx` | `home-page.tsx`, `sign-in.tsx`, `wording.ts` |
| 5 | web `src/one-panel.tsx`, `src/copy-link.tsx`, `src/built-in-browser.ts` | `app.tsx`, `room-page.tsx`, `sign-in.tsx`, `home-page.tsx`, `environment.ts`, `main.tsx` |
| 6 | web `src/{top-bar,results-panel,current-song,queue-list,room-warnings,invite,end-room}.tsx`, `src/style/room.css` | `room-contents.tsx`, `add-song.tsx`, `wording.ts` |
| 7 | `docs/checks/<date>-page-look.md` | `README.md`, `docs/diagrams/4-physical.*` |

---

### Task 1: The cloud tells pages what the new pages need

**Files:** as in the file map. Tests: `packages/core/test/usecases/{start-room,join-room}.test.ts`, `packages/protocol/test/messages.test.ts`, `apps/cloud/test/{pair-and-join,room-connections,video-link}.test.ts`, `apps/web/test/{stand-ins.ts,pages.test.tsx}`.

**Interfaces — Produces:**
- `RoomView.ownWaiting: { readonly count: number; readonly limit: number }`: how many songs this person has waiting, and `MAX_WAITING_PER_PERSON`. Not in `ScreenView`.
- `welcome` gains `now: number`, the cloud's time in milliseconds. It stays out of the view, because a changing view is sent to everyone at every event.
- `readSpeaker(deps: RegistryDeps, by: PersonId): Promise<Speaker>` in `packages/core/src/usecases/read-speaker.ts`, where `Speaker = { readonly isPaired: boolean; readonly isWaiting: boolean; readonly room: { readonly id: RoomId; readonly code: Code } | null }`. `isWaiting` means the paired player is connected to the Registry; it is false while a room is open.
- `GET /api/speaker` answers exactly `Speaker`. `RegistryObject.speakerOf` returns `readSpeaker`. `readPairing` stays as it is for part 2.

- [ ] **Step 1: Write the failing tests**
  - Core, `a speaker is reported as unpaired, waiting, away or in a room`: the four answers `{false,false,null}`, `{true,true,null}`, `{true,false,null}`, `{true,false,{id,code}}`, using the world's players.
  - Core, `a view counts the reader's own waiting songs`: in the existing full-view test, `ownWaiting: { count: 1, limit: 5 }` for Ann; the current song does not count.
  - Protocol: add `now` and `ownWaiting` to the round-trip messages.
  - Cloud: change the seven `speaker(...)` expectations in `pair-and-join.test.ts` to the new shape; `welcome carries the cloud's time`: `now` lies between `Date.now()` before and after connecting.
  - Cloud, `accepts a link without https`: `youtu.be/<id>`, `www.youtube.com/watch?v=<id>` and `music.youtube.com/watch?v=<id>` give the ID; `hello`, `javascript:alert(1)` and `youtube.com.evil.example/watch?v=<id>` give null.
- [ ] **Step 2: Run** `pnpm test`. Expected: the new and changed tests fail, nothing else.
- [ ] **Step 3: Implement.** For links: if the text has no `scheme://`, try it again with `https://` in front, through the same checks. In the web app, `api.speaker()` returns the new shape and `home-page.tsx` uses only `isPaired` for now.
- [ ] **Step 4: Run** `pnpm fix && pnpm check`. Expected: pass.
- [ ] **Step 5: Commit** `feat: tell pages about the speaker, own songs and the time`

---

### Task 2: Colours, letters, logo and shapes

**Interfaces — Produces:**

```ts
// song-colour.ts
export type SongColour = { readonly hue: number; readonly strength: number };
export const ownColour: SongColour;                       // { hue: 195, strength: 0.07 }
export const strongestAllowed: 0.11;
export function songColour(pixels: Uint8ClampedArray): SongColour; // RGBA, any size
// use-song-colour.ts: sets --h and --c on <html>; null means ownColour
export function useSongColour(environment: Environment, videoId: string | null): void;
// environment.ts gains: the RGBA pixels of a picture drawn at 48 by 27; rejects if it cannot be read
readPicture: (address: string) => Promise<Uint8ClampedArray>;
// components
export function Logo(props: { isLink?: boolean });        // role "img", label "Mueue"; isLink: <a href="/">
export function Icon(props: { name: IconName });          // aria-hidden; "search" | "alert" | "arrow" | "google"
export function Sleeves();                                // the three stacked covers, aria-hidden
export function SongPicture(props: { videoId: string; size: "small" | "large" }); // alt=""
```

- Addresses: `https://i.ytimg.com/vi/<videoId>/mqdefault.jpg` for small and for colour, `hqdefault.jpg` for large. The colour request adds `?colour` and `crossOrigin = "anonymous"`: without a different address, the browser may reuse a copy it is not allowed to read.
- The method of `songColour` is `colourOf` in the Room mockup: OKLab, 24 hue bins weighted by strength, the strongest bin wins, `strength = min(0.11, bin / pixels * 5)`. Copy its constants exactly.
- `theme.css` holds every colour as `light-dark(<light>, <dark>)` with `color-scheme: light dark` on `:root`. Take the values of `--ink --soft --edge --on --bg --card --next --field --act --side` from the Room mockup, `--bad` from the Home mockup, and name the results panel's two colours `--raised`.
- `theme.css` imports both font packages' `index.css` and has the "reduce motion" rule. `main.css` imports the other style files and is linked from `index.html`. Vite puts fonts under `/assets`.
- `icon.svg` is `docs/superpowers/specs/2026-12-31-page-design/icon.svg`, unchanged. The page title is `Mueue`.
- `_headers`: the policy above and no caching rule for `/assets/*`, because a missing asset is answered with the Home page, which a browser would then keep for a year under a script's address.

- [ ] **Step 1: Write the failing tests** in `test/song-colour.test.ts`, `test/contrast.test.ts` and `test/use-song-colour.test.tsx`
  - `finds the hue of a plain picture`: all pixels `(200,30,30)` give a hue within 2 of 28; `(30,60,200)` within 2 of 266; both strengths are 0.11.
  - `a grey, black or white picture gives no strength and never fails`: strength below 0.005, hue a finite number.
  - `a small bright area wins over a large grey one`: 20% `(200,30,30)`, 80% `(128,128,128)`: hue within 2 of 28.
  - `text and edges stay readable for every song`: read `theme.css` with `?raw`, and for hues 0 to 359 and strengths 0, 0.04, 0.07 and 0.11, in light and dark, convert `oklch` to sRGB, clipping each channel. At least 4.5: `--ink` and `--soft` on `--bg`, `--card`, `--next` and `--raised`; `--on` on `--act`; white and `#f5f2f7` on `--side`; `#f5f2f7` on `--side` under a white picture dimmed as the mockup's `.haze` does (62% of `rgb(128 128 128)`); `--bad` on `--card`. At least 3: `--edge` on `--bg`, `--field` and `--raised`.
  - `a late picture of an earlier song changes nothing`: two songs in turn, the first picture answers last; `--h` belongs to the second.
  - `a picture that cannot be read leaves our own colour`: `readPicture` rejects; `--h` is `195` and `--c` is `0.07`.
- [ ] **Step 2: Run** `pnpm vitest run --project unit apps/web`. Expected: the new files fail to import.
- [ ] **Step 3: Implement.** If a mockup colour fails the contrast test, change its lightness only, by the smallest step of 0.005 that passes, and list it in the commit message. The builder has no internet: the coordinator installs the two packages first.
- [ ] **Step 4: Run** `pnpm fix && pnpm check && pnpm build:web`, then `grep -rE 'data:|googleapis|gstatic' apps/web/dist`. Expected: checks pass, the search finds nothing, and `dist/assets` holds the woff2 files.
- [ ] **Step 5: Commit** `feat: add the Mueue colours, letters and logo`

---

### Task 3: What the Room page has to know

**Interfaces — Produces:**

```ts
// page-actions.ts
export type Refusal = { readonly action: FromPage["type"]; readonly reason: string };
// Lookup "found" gains: the video IDs this page has added from these results
readonly added: readonly string[];
dismiss(): void;               // forgets the lookup, its unanswered request and a refusal about it
// room-connection.ts
RoomState.refused: Refusal | null;
RoomState.cloudAheadMs: number;  // welcome.now minus this computer's clock; 0 before the first welcome
RoomConnection.dismiss(): void;
// remembered-rooms.ts
last(): string | null;         // the code opened most recently
// progress.ts
export function elapsedSeconds(play: PlayView, isPaused: boolean, cloudNow: number): number;
export function timeText(seconds: number): string;
```

- After an accepted **Add** the lookup stays, with the video in `added`. Today it disappears.
- `results` that arrive again for the same lookup keep `added`.
- `elapsedSeconds` is `positionSeconds` while starting or paused; otherwise it adds the time since `measuredAt`. The answer is never below 0 or above a known `durationSeconds`.

- [ ] **Step 1: Write the failing tests** in the existing files and `test/progress.test.ts`
  - `results stay open after adding, and remember what was added`
  - `results sent again after a reconnect still know what was added`
  - `dismissing while the speaker is still looking lets the person ask again at once`: `dismiss()`, then `ask()` sends a second `ask-link`; the late answer to the first changes nothing.
  - `a refusal says which action it was about`: `{ action: "add-song", reason: "limit-reached" }`.
  - `a computer whose clock is wrong still knows the cloud's time`: page clock 120 000 ms behind, `cloudAheadMs` is 120 000, and `elapsedSeconds` for a song measured 30 s ago at position 0 is 30.
  - `progress stands still while starting and while paused`, `progress never passes the song's length`, `progress without a known length keeps counting`.
  - `timeText`: `0 → 0:00`, `271.9 → 4:31`, `3723 → 1:02:03`.
  - `the last room is the one opened most recently`: remember A, B, then A again: `last()` is A; forget A: B; clear: null.
- [ ] **Step 2: Run** `pnpm vitest run --project unit apps/web`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Existing components show `refused.reason` where they showed `refused`.
- [ ] **Step 4: Run** `pnpm fix && pnpm check`. Expected: pass, with the two old expectations about a cleared lookup and a plain refusal changed.
- [ ] **Step 5: Commit** `feat: keep results open and follow the song's time`

---

### Task 4: Home

**Interfaces**
- Consumes: Tasks 1 to 3.
- Produces: `HomePage(props: { environment; open; refusal: CodeRefusal | null })`, `type CodeRefusal = { readonly code: string; readonly reason: string }` in `join-panel.tsx`; `SignIn(props: { returnPath: string })` as the **Continue with Google** button; `CodeForm(props: { label; hint; action; isBusy; error: string | null; value: string; send })`; the test helper `tab(...)` in `test/tab.tsx`, moved from `pages.test.tsx`, with a stand-in `readPicture`.
- `apps/web/gallery/` with `index.html`, `main.tsx` and `scenes.ts`: runs the real `App` with stand-ins, one scene per state, with switches for scene and light or dark. Started by `pnpm --filter @lmq/web gallery` (`vite gallery`). It is a tool for looking and is never part of the build. Tasks 5 and 6 add their scenes.

The situations are the table in section 6 of the page design. Decisions it leaves open:

- **Speaker not waiting:** on the first answer without a room, show "Looking for your speaker…" and ask once more after 3 seconds. Only then show "Your speaker is not connected". No further asking except on returning to the tab and **Check again**. Returning asks only when Home shows a paired speaker without a room.
- **Start room refused:** `player-offline` shows the offline state; `service-full` shows "Every room is in use. Try again later, once another room has ended."; anything else its words from `wording.ts`.
- **Codes:** the error is under its field, tied to it with `aria-describedby`, with `aria-invalid`. For a wrong room code: "No open room has this code. Check it and try again." For a wrong pairing code: "That code is not right. Use the newest one the player shows."
- **Back to your last room** opens `{ code: last() }` and is left out if it equals the open room's code.
- A failed Google sign-in (`?sign-in=failed`) shows "Sign-in failed. Try again." beside the Google button. A failed first load keeps **Try again**, in the speaker panel.

- [ ] **Step 1: Write the failing tests** in `test/home.test.tsx`; move the existing Home journeys there
  - `someone signed out can type a code first`: Join opens `/r/ABC234`.
  - `coming back takes one press`: with a remembered room, "Back to your last room" and its code show; pressing connects to that room without `POST /api/join`.
  - `an owner's open room is offered with its code, not twice`: `room: { id, code: "ABCDEF" }` and the same code remembered: **Open your room** is there, "Back to your last room" is not.
  - `a speaker that needs a moment is not called offline`: first answer `isWaiting: false`, second `true` after 3 seconds: "not connected" never appears, **Start room** does.
  - `a speaker that stays away is explained, and Check again finds it`: still away after 3 seconds: **Start room** is disabled; no further request in 10 minutes; **Check again** asks once and enables it.
  - `coming back to the tab asks again about an absent speaker`
  - `a full service is explained under Start room`
  - `a wrong pairing code is explained at its field`
  - Existing: pairing, pairing again after a lost answer, signing out in one tab.
- [ ] **Step 2: Run** the file. Expected: the new tests fail.
- [ ] **Step 3: Implement** the components, `home.css` and the gallery with these scenes: signed out, coming back, no speaker, wrong pairing code, looking, ready, offline, open, full.
- [ ] **Step 4: Run** `pnpm fix && pnpm check && pnpm build:web`. Expected: pass; `dist` holds nothing from `gallery`.
- [ ] **Step 5: Look** at every scene next to the mockup at 1366 by 768 and 390 by 844, in light and dark. Correct what differs.
- [ ] **Step 6: Commit** `feat: give Home the Mueue look`

---

### Task 5: Invites, refused codes and everything that is one panel

**Interfaces — Produces:**

```ts
export function OnePanel(props: { heading: string; children: ComponentChildren }); // logo on top, sleeves, heading
export function CopyLink(props: { link: string; copy: Environment["copy"] });      // moved out of room-contents.tsx
export function isBuiltInBrowser(userAgent: string): boolean;
// environment.ts gains
userAgent: string;
// RoomPage gains; App uses it to show Home at "/" with the refusal
onRefused: (refusal: CodeRefusal) => void;
```

- `isBuiltInBrowser` is true for an Android web view (`; wv)`), for an iPhone or iPad with `AppleWebKit` but no `Safari/`, and for the names `Telegram`, `Zalo`, `FBAN`, `FBAV`, `Instagram`, `Line/`, `MicroMessenger`. Nothing else.
- In such a browser `SignIn` shows "Open this in your browser", the explanation from the mockup and **Copy link** instead of the Google button, on Home and on the invite page. The link is the invite link, or our address on Home. Below it, a plain button **Sign in here anyway** shows the normal button, in case the guess was wrong.
- `no-such-room` and `too-many-attempts` call `onRefused`. The address becomes `/` by replacing, and Home shows the code and the reason at the field. `try-again` keeps its own panel with **Try again**.
- One panel each: "Join room K7PX4M" with the privacy line; connecting; "The room has ended"; "You are not in this room"; connection problems. Each has a **Home** link.

- [ ] **Step 1: Write the failing tests** in `test/built-in-browser.test.ts` and `pages.test.tsx`
  - `built-in browsers are recognised and ordinary ones are not`: a table of full user agents. True: Telegram on Android, an Android web view, an iPhone web view without `Safari/`, Zalo, Facebook on iPhone. False: Chrome on Windows and Android, Edge, Firefox on Linux and Android, Safari on Mac and iPhone, Chrome on iPhone (`CriOS`).
  - `a refused code returns to Home with the code still there`: open `/r/ZZZZZZ`, `no-such-room`: the address is `/`, the field holds `ZZZZZZ`, the reason is tied to it, and nothing connects.
  - `a remembered room that has ended is no longer offered`
  - `too many wrong codes are explained at the field`
  - `an invite link in Telegram offers the link instead of Google`: **Copy link** copies `<origin>/r/ABCDEF`; the sign-in form is absent until **Sign in here anyway**.
  - `an invite link asks only for the sign-in and says what is kept`: "We do not keep your email."
  - Existing: only a passing failure offers **Try again**; a room that ends says so; not a member.
- [ ] **Step 2: Run** them. Expected: the new tests fail.
- [ ] **Step 3: Implement**, and add gallery scenes: wrong code, invite, chat app, connecting, ended, not a member, connection problem.
- [ ] **Step 4: Run** `pnpm fix && pnpm check`. Expected: pass.
- [ ] **Step 5: Look** at the new scenes as in Task 4.
- [ ] **Step 6: Commit** `feat: bring refused codes home and guide people out of chat apps`

---

### Task 6: Room

**Interfaces**
- Consumes: `RoomState`, `elapsedSeconds`, `timeText`, `useSongColour`, `SongPicture`, `CopyLink`.
- Produces: `RoomContents(props: { connection: RoomConnection; view: RoomView; environment: Environment })`.

The elements are the table in section 6 of the page design. Decisions it leaves open:

- **Panel:** open while there is a lookup, or a refusal about `ask-link` or `add-song`. **Close**, Escape and a press outside the field, panel and any dialog all call `connection.dismiss()` and empty the field. Escape returns the focus to the field. While it is open the queue is `inert`; below 861 pixels the current song fades too.
- **Row:** title, channel and length, then **Add**. If its video is in `added`: "Added, 3rd in line" while it waits, otherwise "Added", with a button that keeps the focus and does nothing (`aria-disabled`). Songs that others have waiting keep **Add**: the room answers.
- **Limit:** when `ownWaiting.count` reaches `ownWaiting.limit`, **Add** is disabled and the panel says "You have 5 waiting. A slot opens when one plays.", with the number from the view.
- **Field:** `type="text"`, `inputmode="url"`. Off when the speaker is offline or the connection is lost, with the hint "Not available right now".
- **Current song:** redrawn once a second through `environment.later`, only while it moves. The bar is a `progressbar` with the times as its text, and is not a live region. A song without a known length shows no bar.
- **Warnings:** one `role="status"` strip. Lost connection comes before speaker offline, and that before three failures. Texts from the mockup, except: speaker offline for the owner, "Check that its computer is on and connected. The room ends if it stays away too long."; three failures for the owner, "Check the player on the speaker's computer, then end this room and start a new one."
- **Nothing playing:** "Pick a song", "The speaker is ready. Whatever you add plays right away." After three failures: "The music has stopped". With the speaker offline, only the heading shows.
- **Queue:** an ordered list. With nothing waiting: "Nothing is waiting. Add a song." The count reads "You have 1 of 5 waiting".
- **End room:** a dialog with the mockup's words, **Keep the room** and **End room**. A refusal shows in it.
- Songs slide and pop in through `element.animate`, 350 ms, and not when reduced motion is set.

- [ ] **Step 1: Write the failing tests** in `test/room.test.tsx`; move the existing Room journeys there
  - `sign in, open a link, join, paste, add, and see the song waiting`, adjusted: after **Add** the panel stays, says "Added, 2nd in line", and offers no second **Add**.
  - `results close with Close, Escape and a press outside`: three cases; each empties the field and frees the queue; after Escape the field has the focus.
  - `pressing inside the results does not close them`
  - `a refused link is explained in the panel`
  - `at the limit Add is off and the page says why`: `ownWaiting: { count: 3, limit: 3 }` shows "You have 3 waiting."
  - `progress moves with the song and stands still while starting`: advance the clock 10 seconds in both cases.
  - `the page follows the song's colour and returns to its own`: a current song, then none.
  - `nothing playing asks for a song, not for the first one`
  - `after three failures the owner is told to start a new room`
  - `a very long title stays text and stays whole for a screen reader`: 300 letters, Vietnamese and an emoji.
  - `controls that do not work yet are absent`: an owner's view with every action: no button named Skip, Pause, Remove, Unpair or Search.
  - Existing: end the room with confirmation, copy the link, a link that cannot be copied, markup shown as text, reconnecting, signing out in another tab.
- [ ] **Step 2: Run** the file. Expected: the new tests fail.
- [ ] **Step 3: Implement** the components, `room.css`, and gallery scenes: playing as guest and owner, starting, one result, refused link, looking, added, at the limit, nothing playing, offline, lost, three failures, long titles, ending.
- [ ] **Step 4: Run** `pnpm fix && pnpm check && pnpm build:web`. Expected: pass.
- [ ] **Step 5: Look** at every scene as in Task 4, and also at 1920 by 1080 and 360 by 740. No scene scrolls sideways.
- [ ] **Step 6: Commit** `feat: give the Room page the Mueue look`

---

### Task 7: Check it for real

- [ ] **Step 1: By hand, locally.** Every gallery scene at the sizes in section 5 of the page design, light and dark, in Chrome and Firefox. The whole visit with only a keyboard, once with a screen reader and once with reduced motion.
- [ ] **Step 2: Diagram.** Add one line to `4-physical`: browsers load song pictures from YouTube. Rebuild it as `docs/diagrams/README.md` says. Look at `2-process` and `5-scenarios` and say whether they still match.
- [ ] **Step 3: README.** Call the pages Mueue and say that the look is in place. Commit `docs: describe the Mueue pages`.
- [ ] **Step 4: Fresh review** of the whole branch against the page design, then fix what it finds.
- [ ] **Step 5: Pull request into `dev`.** The Product Owner merges.
- [ ] **Step 6: Deploy**, only when the Product Owner says so. Then, together with them: the "done when" list of part 1; an invite link opened from Telegram on a laptop, an Android phone and an iPhone, writing down each phone's user agent; 10 real songs including a black and white picture; no errors about blocked content in the console.
- [ ] **Step 7: Record** the results in `docs/checks/<date>-page-look.md`, without names or emails, and commit `docs: record the page look check`.

## Where each requirement is covered

| Page design | Task |
|---|---|
| 5: name, logo, tab icon, letters, colour, contrast, security header | 2 |
| 5: shapes, motion, keyboard, sizes | 2, 4, 5, 6, checked in 7 |
| 6: Home, and what it needs from the cloud | 1, 4 |
| 6: refused codes, invite page, chat apps, one-panel pages | 5 |
| 6: Room, progress, own count, results panel | 1, 3, 6 |
| 6: done when; 9: checks by hand | 7 |
| 9: automated checks | 1 to 6 |

## Who builds

Task 1 goes to Grok, as the plans before it. Tasks 2 to 6 are page work and go to Claude Sonnet. Claude Opus coordinates, reviews each task, commits, and does Task 7. The Product Owner merges and decides on deploying.
