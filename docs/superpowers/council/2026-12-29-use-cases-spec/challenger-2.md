# SPEC review — Round 2

Digest verified. I reviewed the full revised specification, the Architect’s response and the unchanged domain baseline. Live GitHub access remains unavailable.

## Previous findings

| ID | Status | Reason |
|---|---|---|
| S1 | **Closed** | Ending the room before changing the pairing removes the authorization gap. The final Registry recheck protects a newer pairing or room. [Spec 49–52](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L49) |
| S2 | **Closed** | D1 requires a play-specific stop when no successor starts, covering skips and startup timeouts. [Spec 93–97](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L93) |
| S3 | **Closed** | D11 records startup while away before reconciliation. The domain can clear the outstanding deadline, renew a loading request, and settle an offline ending or failure. [Spec 105–107](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L105), [playback.ts 72–110](packages/core/src/domain/playback.ts#L72) |
| S4 | **Closed** | B1 explicitly directs the waiting player into the room. Although `Room.open` initially assumes an online speaker, `playerLost` and `playerReturned` support the required initial offline interval. Suppressing synthetic lifecycle log entries is an application responsibility. [Spec 68–71](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L68), [room.ts 290–302](packages/core/src/domain/room.ts#L290) |
| S5 | **Closed** | Request order now determines which answered result set remains selectable. [Spec 24](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L24) |

## New findings

### S6 — Major — A delayed play command can replace a newer play

**Evidence:** [Spec 93](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L93), [ARCHITECTURE 77](docs/ARCHITECTURE.md#L77), [design 210](docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md#L210).

**Trigger:** The owner skips starting play A. The player receives the command for B, then a delayed command for A. One out-of-order delivery is sufficient.

D1 says a play command replaces whatever the player was playing. It explicitly protects against stale stops but leaves replacement commands unconditional. Following that contract can resurrect A and interrupt B, violating the hard playback invariant.

**Smallest fix:** Qualify replacement by requiring the player to ignore duplicate or superseded play commands, including a delayed play arriving after its stop. Require an observable acceptance case. Leave the ordering mechanism to the Builder.

### S7 — Major — Reconnection omits a retained paused play

**Evidence:** [Spec 105–107](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L105), [design 86, 201](docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md#L86), [play.ts 90–115](packages/core/src/domain/play.ts#L90).

**Trigger:** The owner pauses a playing song. The player disconnects and reconnects with that same song still loaded and paused. This requires one ordinary disconnection.

D11 enumerates loading, sounding, ended, failed and holding nothing. A successfully started, retained paused play fits none of those states. The existing acceptance case covers restarting while paused, which is a different transition.

**Smallest fix:** Include a retained paused play at its actual position in the return contract. Reconcile it without replay, a new startup deadline or another start log. Verify that it remains paused until resumed.

### S8 — Minor — The pre-connection add acceptance case is unreachable

**Evidence:** [Spec 58, 68, 89–91, 97](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L58).

**Trigger:** A guest tries to add a song before the player first reaches a newly created room.

C1 and C2 require an online player to obtain results. C5 requires trusted results belonging to that requester. A fresh room cannot yet have acquired those results through its public actions.

The initial offline safeguard is sound. The proposed acceptance scenario cannot establish its prerequisite through the specified public journey.

**Smallest fix:** Verify that initial handoff blocks search and playback, then verify normal search and add after connection. Exercise retention of waiting songs separately through an established room losing its player.

All five original findings are closed. **Two new majors remain open.** The four proposed defaults still require Product Owner approval.

VERDICT: CHANGES REQUIRED 51a8e0520d3c46035fd3c84e7592c7366cea95cf029ddc7ae0e944de0709ca33