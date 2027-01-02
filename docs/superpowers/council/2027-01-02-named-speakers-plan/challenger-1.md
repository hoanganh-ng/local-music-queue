# Architecture Challenger · Plan round 1

The plan covers the office → home → office journey. The following fixes fit the frozen design. References to the plan are to `2027-01-02-named-speakers-implementation.md`. Source paths below start at `packages/core`, `apps/cloud` or `apps/web`.

## P1 · Major · An old Room can silently lose the name

During the staggered deploy (`request.md:25–27`), one owner starts a named speaker. The new Registry can call an old Room's `create`, which accepts the request, takes only place, owner and pairing, and saves an unnamed room. A positive liveness check then publishes it. After upgrade that missing name still means unnamed (plan 130–137). Optional page fields cannot recover it.

See `cloud/src/room-object.ts:74–76`, `core/src/usecases/create-room.ts:8–18` and `settle-start.ts:10–21`. Similarly, today's `cloud/src/room-entry.ts:33` ignores a start body and `registry-object.ts:50–52` takes only a profile.

Give changed start and named-create calls distinct entry points so an old receiver fails safely. Accept an old in-flight creation as unnamed. Exercise both version directions, including an old page view with absent fields. The new page currently casts the view directly (`web/src/room-connection.ts:198–202`).

## P2 · Major · A switch can report either outcome too early

One interruption after A ends suffices. B may have only a reservation, or it may be saved and awaiting publication. Today's speaker read exposes both as open. Today's start can report failure and a saved wake-up subsequently publishes B (`core/src/usecases/read-speaker.ts:14–24`, `start-room.ts:38–43,56–61`, `core/test/usecases/start-room.test.ts:379–385,419–430`). Even a rejected close leaves its outcome unknown (`close-room.ts:6–12`). Plan 88–89, 104 and 178 leave Home free to open a missing room or announce that a successful start failed.

Reserve `start-failed-after-end` for confirmed closure and definite failure. Return a retryable uncertainty otherwise. Show **Open** only for a published room on the requested pairing. Repeat the same selection safely, rechecking the confirmed room ID before any close.

Use `core/test/usecases/world.ts:425–444` for the switch interruption and replay proof required by `2026-12-29-use-cases-and-ports.md:69–72`. Extend plan 114 and 146 with today's nonempty `starting` and separate `pairingIds` (`cloud/src/registry-record-shape.ts:23–33`). After save and reload, the saved wake-up alone must release a missing room or publish an existing one with its original pairing. The other player must wait.

## P3 · Major · A successful rename can disappear during start

An owner starts in one tab and renames in another before creation finishes. There need be no failure. The reservation captured X, the Registry saves Y, and rename against a missing room quietly succeeds. The reread still sees Y, so nothing corrects the later creation with X (plan 130, 134–135, `core/src/usecases/start-room.ts:33–40,56–60`). This breaks `2026-12-31-page-design.md:264`.

While that pairing is starting, return `try-again` before saving a rename. Hold creation to prove this case. For plan 144, deliver the earlier name last and check both the final guest view and Registry. Two sequential saves would miss the fault.

## P4 · Major · The card cannot confirm delivery to the room

One owner saves once while the Room is unreachable. The Registry already has the new name. Home gets the same `try-again` as for a lost success response (`web/src/api.ts:29–38`, plan 41, 135–136). Matching the refreshed card can dismiss the only retry while guests still see the old name.

Keep the field and Save available on uncertainty. Exercise plan 145 and 181–182 together with a matching card, stale guest view and same-name retry. For a lost unpair response verify that the selected pairing disappeared while its sibling remained (`web/src/speaker-change.ts:83–97,136–140`).

## P5 · Major · Two legal names double as parser results

Every time an owner types `none` or `too-long`, plan 54–56 gives the caller identical runtime strings for a valid name and a status. A TypeScript brand disappears at runtime. Use the existing `Outcome` with a nullable name on success (`core/src/domain/outcome.ts:1–7`). Check both literals and blank input.

## P6 · Major · The two length rules disagree

An owner pasting 40 👩🏽‍💻 characters supplies 40 graphemes and 280 UTF-16 units. Plan 86 rejects what lines 26, 42 and 107 promise. The mockups' `maxlength="40"` truncates even ordinary emoji (`home.html:223`, `room.html:790`).

Use the same 40-grapheme rule in both windows and the cloud. Drop the 200-unit name rule and avoid copying the HTML limit. Keeping a second product limit would require a design change (`2026-12-28-shared-speaker-room-design.md:112`).

## P7 · Major · The task boundaries break the web app

On every clean run the Builder must check and commit only each task's files (plan 24–25, 34, 48, 121, 158, 196). Include the direct callers and fixtures in the task changing their contract.

- Task 1 deletes an import used by the exhaustive refusal table (`web/src/wording.ts:10,32–42,53–59`). Type-only changes still leave Home requesting a removed URL and posting a bodyless start (`web/src/api.ts:44–50`). Move the HTTP cutover together with its Home callers and fixtures. Include `web/src/home-page.tsx:20–24` and `web/test/pages.test.tsx:150–155,298–303`, which assume one speaker and the old **Start room** button.
- Task 4 needs `web/src/room-contents.tsx:38–67`. The laptop pencil in `current-song.tsx:40` sits outside the dialog provider, whose default opener does nothing (`room-dialogs.tsx:13–15,66–69`). Put both openers inside it and pass the page's fetch function. Exercise the actual pencil in plan 211.

## P8 · Minor · Old Home can still change a pairing

An owner with an already open pairing or unpairing form can submit it once after deploy. Both requests still match (plan 29, 78, 81 and `web/src/api.ts:44–50`). Narrow the retry-until-reload statement to incompatible operations. Check old request bodies against the new routes, including a rejected bodyless start.

**Cut** the named browser tab (plan 204) and the guest naming window scene (218). The design promises the name inside the room and an owner-only edit control. A guest view without that control already proves the distinction.

VERDICT: CHANGES REQUIRED 440d124108587eaa656a6483cffb275282611b9bb635b960611253ae1f64f898
