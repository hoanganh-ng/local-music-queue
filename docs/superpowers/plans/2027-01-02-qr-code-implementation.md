# QR code and the time a room ends: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People join by scanning a QR code in **Invite**, and the owner reads when the room ends if the speaker stays away.

**Architecture:** The room's view tells pages the time, worked out in the domain beside the other deadlines. The QR code is drawn by the page as one SVG path.

**Tech Stack:** TypeScript, Preact, valibot, `lean-qr` 2.7.4 (MIT, no dependencies, under 4 KB compressed; an own encoder would risk codes that do not scan).

**Spec:** [Page design](../specs/2026-12-31-page-design.md), section 7, group 5. Approved by the Product Owner on 2027-01-02 with pictures of the **Invite** window.

## Global Constraints

- `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md` and `docs/TESTING.md` are binding. `pnpm check` passes at the end.
- "Pages never work these out": the page gets the time from the cloud.
- Text, exactly: "Scan this, or share the link. Nothing to install." · "QR code with the invite link" · "Check that its computer is on and connected. The room ends at {time} if it stays away."
- Black on a white field in the light and the dark look. Squares of 8 pixels, with an empty edge of 4 squares. Smaller in a low or narrow window, so that the window fits without scrolling. Look and size are replaced by Task 3.
- The link is never sent to another service.
- Gaps come from the scale 4, 8, 12, 16, 24, 32, 48.

## Review Focus

- A room quiet for long ends by the 12 hours without activity before the 4 hours without a speaker are over: the earlier time is shown.
- The speaker is missing from the first moment of a room: the time is there.
- The speaker returns and is lost again: the time is the new one.
- The dark look: the code stays black on white.
- A laptop window 640 pixels high, and a phone 360 by 640: the code, the room code and both buttons are visible without scrolling.

---

### Task 1: The room tells when it ends without its speaker

**Files:** Modify `packages/core/src/domain/room-schedule.ts`, `packages/core/src/usecases/room-view.ts`, `packages/protocol/src/to-page.ts`, `apps/web/src/room-warnings.tsx`, `apps/web/src/chat-line.tsx`, the gallery scenes and stand-ins that build a view. Create `apps/web/src/time-of-day.ts`. Test: the existing test files of each.

**Interfaces:**
- `room-schedule.ts`: `endsWithoutSpeakerAt(state: { lastActivityAt: EpochMs; playerLostAt: EpochMs | null }): EpochMs | null`. Null with the speaker there; otherwise the earlier of `playerLostAt + PLAYER_AWAY_MS` and `lastActivityAt + ROOM_INACTIVE_MS`.
- `RoomView.endsAt: EpochMs | null`; in `to-page.ts` `endsAt: v.nullable(nonnegativeInteger)`. Not in `ScreenView`.
- `time-of-day.ts`: `timeOfDay(at: EpochMs): string`, with the format `chat-line.tsx` has today, used by both.

- [ ] Tests first, named as rules: `tells no end while the speaker is there`; `ends 4 hours after the speaker was lost`; `ends earlier when nobody did anything for 12 hours`; `counts again from a new loss`. In the use case tests: `the view says when the room ends while the speaker is away, and forgets it on return`, also for a room whose speaker is missing from its first moment. In the page's room tests: `the owner reads when the room ends, a guest does not`.
- [ ] See them fail, implement, see them pass. The guest's warning stays as it is.
- [ ] Commit: `feat: tell the owner when a room ends without its speaker`

### Task 2: The QR code in Invite

**Files:** Create `apps/web/src/qr-code.tsx`. Modify `apps/web/src/invite.tsx`, `apps/web/src/style/queue.css` (or a new `style/invite.css` if that is clearer), `apps/web/src/copy-link.tsx` only if the layout needs it. Test: `apps/web/test/room.test.tsx`.

**Interfaces:**
- `QrCode({ text, label }: { text: string; label: string })`: an `svg` with `role="img"`, `aria-label={label}`, and one `path` from `toSvgPath(generate(text, { minCorrectionLevel: correction.M }))`, with the empty edge inside its `viewBox`. `generate` and `correction` come from `lean-qr`, `toSvgPath` from `lean-qr/extras/svg`.

- [ ] Extend the test `Invite shows the code and copies the link`: the image is there by its label, and its path is the one for `{origin}/r/{code}`.
- [ ] Order in the window: heading, text, QR code, room code, then **Close** and **Copy link** on one row at the right as in the approved picture, **Copy link** as the main button. "Link copied." appears without moving anything. When the browser refuses to copy, the link is shown as today and the window may grow.
- [ ] Check in the gallery, light and dark: 1366 by 640, 1366 by 768, 360 by 640, 390 by 844. The coordinator reads the code back from the pictures.
- [ ] Commit: `feat: scan a QR code to join a room`

### Task 3: The QR code looks like Mueue

Asked for by the Product Owner after Tasks 1 and 2 were built and reviewed. They chose drawing B of four. It is a drawing, not code to copy: `qr-drawing-b` in the coordinator's hand-over.

**Files:** Modify `apps/web/src/qr-code.tsx`, `apps/web/src/style/invite.css`, `apps/web/src/style/theme.css`. Create `apps/web/src/qr-shape.ts`, which turns a code into paths and knows nothing of the page. Test: `apps/web/test/qr-shape.test.ts`, `apps/web/test/room.test.tsx`.

**Interfaces:**
- `qr-shape.ts`: `flowingPath(size: number, isDark: (x: number, y: number) => boolean): string`. One closed outline per dark square, in which a corner is rounded with radius 0.5 when neither of its two neighbouring squares is dark. The three corner marks (7 by 7) and the squares whose centre lies within the disc's clear space are left out, also as neighbours.
- Correction level `Q`. The disc has a radius of 4.4 squares and its clear space one of 5.2, both for a code of 37 squares and in proportion for other sizes.
- Corner marks: a ring 1 square thick with a corner radius of 2 on its middle line, and a filled square of 3 with a corner radius of 1.
- The note in the disc is the note that the pages draw already, in white.
- Colour: the dark version of the song's colour that the light look uses for its main buttons, in both looks. It follows the song like the rest of the page.

- [ ] Tests first: `a lone square becomes a circle`; `squares side by side flow together`; `the corner marks and the middle are left out`; `the disc hides less than a tenth of the squares`, for codes of 29 to 45 squares. The Invite test compares with the new drawing and keeps checking the label and the link.
- [ ] Width: the code with its edge is 328 pixels wide at most, whatever its number of squares.
- [ ] A window at least 560 pixels wide and at most 480 pixels high, such as a phone held sideways: the code stands on the left at full height, and heading, text, room code and buttons on the right. Nothing scrolls at 640 by 300. Narrower and that low at once: the code keeps 160 pixels and the window may scroll.
- [ ] Check in the gallery as in Task 2, and also at 640 by 300 and 844 by 390, and with four song colours far apart, light yellow among them. The coordinator reads the code back from the pictures.
- [ ] Commit: `feat: draw the QR code in the song's colour, with the note`

## After the build

Codex reviews the whole branch once, as the change is small, and Task 3 by itself afterwards. Then the pull request, which the Product Owner merges. On the real address: scan from a laptop screen with an iPhone and an Android phone, recorded in `docs/checks/`.
