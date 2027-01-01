# Architecture challenge · installer spec, round 2

Both digests match. Installer refers to `docs/superpowers/specs/2027-01-01-player-installer-design.md`. Room refers to `docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md`.

## Round 1 findings

- **I1 CLOSED.** Installer 97, 141 preserve the first request time across restarts and cover early, late and repeated returns. The existing held failure is processed before the Room issues another command (`packages/core/src/usecases/connect-player.ts` 27–36, 42–47). The deadline belongs to the pending play ID and ends on successful start. A later play of the same video gets its own deadline.
- **I2 CLOSED.** Installer 98–99, 110, 140–142, 147 now require a local sign of life, YouTube readiness and recovery from a frozen page. The local check adds no cloud traffic. The cleanup assumption has a narrower evidence gap below.
- **I3 CLOSED.** Installer 64, 87, 110–117 retain compatible settings and the working version, provide an explicit return, survive terminal loss and reboot, and verify recovery before claiming it. Protocol retirement is outside this release (30). See I10 for the separate effect of a failed trial on the Room.
- **I4 RETAINED · Major.** Every paired owner who completes uninstall leaves the pairing active. Installer 67–69, 143 explicitly limit removal to the machine. This contradicts the PO decision in `request.md` 15 and is absent from the proposed changes at Installer 158–163. Deleting one copy of a secret does not revoke it. The owner must still confirm room closure (Room 109, `apps/cloud/src/room-entry.ts` 25–35, 57–61). **Smallest fix.** Make signed-in Home unpairing the first step for a paired installation, with local removal after confirmation. Alternatively, explicitly mark local-only removal and its surviving cloud pairing for PO confirmation, as done for I5. No terminal sign-in flow is needed.
- **I5 CLOSED.** Installer 30, 71, 96, 160 keep version 1 and explicitly defer the owner warning for PO confirmation. No new refusal tracking, writes or page polling are required now.
- **I6 CLOSED.** Installer 115–117, 140 distinguish deliberate stop from incompatibility. Reinstall and back use the same switch rules.
- **I7 CLOSED.** Installer 85–90, 147 cover live takeover, one audible copy, pairing and room continuity, and the effect of pairing a development copy in production.
- **I8 CLOSED.** Installer 54, 123–126, 147 distinguish the Ubuntu target from untested arm64 and require a runtime check on other systems, audible cold boot before sign-in and a real speaker check on the release build.

## Changed text

### I9 · Minor · A stopped service does not prove cleanup of a hung browser

**Trigger.** A whole-browser hang leaves the snap unable to react to display loss. This is narrower than a frozen page.

**Evidence.** Installer 99, 147, 154 extrapolate from one ordinary stop to every hang. The snap has its own scope. The previous signal test required stopping that scope (`docs/checks/2026-12-28-playback.md` 45). A surviving holder can obstruct reuse of the dedicated profile (`apps/player/src/browser.ts` 142–157).

**Smallest fix.** Keep one-browser recovery as the required outcome. Treat display loss as the observed normal case. Check that a hung browser releases the profile and only one player browser remains. Leave cleanup mechanics to the plan.

### I10 · Major · A candidate can fail the current play before rollback

**Trigger.** Once during an update mid-song, the candidate connects and its page stays alive but YouTube never becomes ready. This is already an explicit test case. No second fault is needed.

**Evidence.** Installer 98, 109–111, 140 give that candidate 60 seconds. Today the player sends the Room hello before opening Brave (`apps/player/src/cloud-connection.ts` 171–178, `main.ts` 83–85). The Room immediately commands the current play (`packages/core/src/usecases/connect-player.ts` 27–36). The player can report failure at 45 seconds (`apps/player/src/speaker.ts` 6, 159–160, 208–211). The Room then removes the play and counts a failure (`packages/core/src/domain/playback.ts` 90–109). Restoring the binary cannot restore that song. With no next song the office stays silent despite successful rollback.

**Smallest fix.** Require that an unready candidate cannot consume an already playing song or count a song failure. For example, establish local playback readiness before taking over Room playback. Extend the existing missing-YouTube check to verify that rollback resumes the same play with the queue and failure count unchanged. This requires no additional cloud protocol.

VERDICT: CHANGES REQUIRED 66b98df8dcb6a934bbab16f96cbd8e15172a1357eb52c186a835ba7a5d719034
