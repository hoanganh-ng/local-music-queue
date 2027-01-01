# Architecture challenge · installer spec

References below use Installer for `docs/superpowers/specs/2027-01-01-player-installer-design.md` and Room for `docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md`. GitHub dev at e81209b matches the reviewed code. The supplied spec digest matches.

## I1 · Major · Restarting renews the same play indefinitely

**Trigger.** One guest adds a song. Brave dies during startup. Each restart can grant the same play another minute. A persistent startup fault repeats this on every attempt.

**Evidence.** Installer 43, 92–94 and Room 230 include recovery in 60 seconds. The player's 45-second timer dies with it (`apps/player/src/speaker.ts` 6, 159–160). The Room suppresses the deadline while disconnected and assigns a fresh one on return (`packages/core/src/domain/room-schedule.ts` 26–27, `playback.ts` 83–87, `play.ts` 74–87). Even the candidate update wait alone can consume 60 seconds (Installer 104–106).

**Smallest fix.** Keep whole-process recovery. Preserve the outstanding request's deadline across local restarts. Require one started or failed outcome within the original window and no late restart of a finished play. Specify who settles expiry if the player cannot return, preserving ordinary offline behaviour (Room 210–211). If the Room must settle it instead of receiving an answer, seek approval for that change. Check a crash late in startup and repeated crashes, not only a kill mid-song.

## I2 · Major · An open page can be silent and unresponsive

**Trigger.** Once during playback the renderer freezes with the stream open, or an update opens the stream but never initializes YouTube. In the first case nothing triggers recovery. In the second the update can pass.

**Evidence.** Room 215 includes an unresponsive browser. Installer 18, 105, 139, 146 cover a kill and an open page. `apps/player/src/main.ts` 169–178 checks only `sound-server.ts` 105–107. In `sound-page.js` 53–56, 74–96 the stream opens independently of readiness. A frozen page also cannot obey a request to close.

**Smallest fix.** Require a responsive local sound page with the playback API ready for update success and detect lost responsiveness locally, including after playback starts. Verify a hung page and abrupt player death leave one functioning browser on the dedicated profile, without touching personal Brave. The snap escapes the service and the observed cleanup after player death took 10 seconds (`docs/checks/2026-12-31-song-length.md` 26–29). Keep the recovery mechanism otherwise unchanged.

## I3 · Major · Rollback promises more than the retained version can deliver

**Trigger.** An owner follows the update warning after their version has been retired. If the candidate fails, the old player is still refused. Separately, any release that passes startup but breaks playback leaves the owner without a stated way back.

**Evidence.** Installer 19, 31, 61–66, 84, 93, 102–108, 117. The only rollback runs before readiness. The old version exits on refusal (`apps/player/src/cloud-connection.ts` 232–235). Retaining files alone cannot restore service.

**Smallest fix.** Keep the last working version and compatible shared state until the candidate proves ready. An interrupted switch must resolve automatically even if the invoking terminal disappears. Verify recovery before reporting success. Expose one explicit way back after readiness. Limit the working rollback guarantee to a previously working, still accepted version. For a retired version, report recovery failure honestly and leave update usable. Keep the current protocol for this release and defer dual-version support until a wire change needs it. Admitting two header values alone proves no message compatibility.

## I4 · Major · Uninstall has no authorized path to remove the pairing

**Trigger.** Every paired owner running uninstall, including offline or during an open room. Deleting the secret strands the cloud pairing. Giving the player permission to end the room would expand its authority.

**Evidence.** Installer 66, 134 and `request.md` 15 require unpairing. Room 109 requires warning about room closure. `apps/cloud/src/worker.ts` 17–19, 36–37 and `room-entry.ts` 25–35, 57–61 require the owner's session and confirmation of the pairing and room. The CLI has a player secret.

**Smallest fix.** Reuse signed-in Home confirmation for a paired uninstall. Require verified removal of this pairing before deleting its secret or declaring success. If verification is unavailable, leave the installation retryable. Check that the room ends, the old credential loses access and a replacement pairing survives.

## I5 · Major · The outdated warning lacks an owner and a clearing event

**Trigger.** On the first reconnect after retirement the player is refused and stops. The owner may already be in the Room or open Home later. After updating, an ordinary disconnect must show offline again.

**Evidence.** Installer 68, 93, 126, 137. `apps/cloud/src/worker.ts` 65–80 closes before identity or routing. Home reads Registry state (`room-entry.ts` 29–31), while Room pages connect directly (worker 55–63). Neither receives this refusal. The player will not retry it.

**Smallest fix.** Identify the player before recording a genuinely old version. Let the Registry associate the reason only with a current pairing, without admitting the socket. Show it only to that owner while offline. Use an owner-only read on offline transition or page opening, with a refresh rule for an already offline page. Clear on compatible return, replacement or unpairing. Unknown credentials and repeat refusals need no write. Avoid recurring page polls and keep the one-write bound, including across object sleep (Room 258–284).

## I6 · Major · Updating can undo an explicit stop

**Trigger.** Every owner who stops the speaker then updates or pastes the installer again while a room remains open can restart music unexpectedly.

**Evidence.** Installer 64 promises off until explicitly started. Lines 104–108 unconditionally restart on both success and rollback. Room 122–124 allows a disconnected room to survive.

**Smallest fix.** Refuse an update while deliberately stopped with a clear explanation. Distinguish this from a service stopped because the player needs updating.

## I7 · Minor · Make the one-time handover observable

**Trigger.** The PO installs once with the hand-started player still playing. The proposed development folder applies only to future launches.

**Evidence.** Installer 82–87, 132. Both use the existing secret and profile (`apps/player/src/main.ts` 52–54, `browser.ts` 27–31). The cloud already replaces a duplicate (`apps/cloud/src/waiting-players.ts` 26–33, `room-player.ts` 90–98). A second copy worked in `docs/checks/2026-12-31-song-length.md` 26. Room 107 still allows only one player per account.

**Smallest fix.** Exercise live takeover with unchanged pairing and room, one audible copy and the old process stopped. Reuse existing takeover. Explain that pairing a development copy to the same production account still replaces the installed speaker. Use local cloud for development.

## I8 · Minor · Narrow the platform claim and release evidence

**Trigger.** Each install on an incompatible 64-bit system or boot before login, and each publication.

**Evidence.** Installer 37, 53, 83, 91, 114, 139–148. [Node 24's official Linux binaries](https://github.com/nodejs/node/blob/v24.x/BUILDING.md#official-binary-platforms-and-toolchains) have host library requirements. [Lingering](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html#enable-linger%20%5BUSER%E2%80%A6%5D) starts the user manager. The signed-in service trial establishes no pre-login audio result. Room 325 requires a real speaker check before each release.

**Smallest fix.** State the tested Ubuntu target, check that bundled Node runs before switching, and record a cold boot with audible output before login separately from sign-in fallback. Report unavailable audio honestly. Require the existing real YouTube and speaker check on the release candidate before publication. Keep arm64 labelled untested.

## First-release cuts

Defer the second protocol until needed, newest-release lookup on every status call and the dedicated log command. Keep update discovery in the update command and point to the journal on failure. The CLI name and repository-wide Latest designation remain PO decisions (`request.md` 18).

VERDICT: CHANGES REQUIRED 5c9e7a0742138b7d458da0449b6b089a9039cbb891fba9037557cf40c619a821
