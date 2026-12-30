Both digests verified. I read the full revised plan and the Architect’s response. Live GitHub access remains unavailable. The local domain and governing documents match cached `origin/dev` at `a10d58f`. The prototype results remain an unverified claim.

## Round-one findings

| ID | Status | Reason |
|---|---|---|
| P1 | **Closed** | Loading returns use `playerReturned(null)`, establishing a fresh deadline for both playback histories. Plan 799, 845–859. |
| P2 | **Closed** | Connection-scoped position numbering rejects duplicates and older corrections. Plan 519, 798, 860–874. |
| P3 | **Closed** | Repeated start checks room liveness and retries after cleanup. Both interrupted ending and overdue expiry are exercised. Plan 452, 482–495. |
| P4 | **Closed** | Failed notification preserves successful publication. A5 supplies recovery. Plan 454, 510, 539. |
| P5 | **Closed** | Persisted request order resolves equal timestamps independently of reply order. Plan 48, 66, 668–683, 716. |
| P6 | **Closed** | `connectMember` returns only the reconnecting person's retained results. Plan 596, 681–682, 716. |
| P7 | **Closed** | Link lookups retain the requested video ID and filter unrelated and repeated results. Plan 44, 661, 684–691, 716. |
| P8 | **Closed** | Core projects role permissions and checks the requesting connection. The web import violation and screen mutation path are addressed. Plan 186, 278, 358, 602–612. |
| P9 | **Closed** | Responses and repeated-command views use the final record after advancement. The overdue-vote return case is named. Plan 157, 175, 189, 981. |
| P10 | **Retained — Major** | The harness now interrupts sends and notices, but its assertions still miss an essential authority interval. Details below. |
| P11 | **Retained — Major** | The reconnect proofs are complete. The required command-inversion proof remains inconsistent with its scenario. Details below. |
| P12 | **Closed** | The missing handoff, delivery, stale-ballot, mix-recovery and party assertions are now named. Plan 315, 716, 762, 981, 1025, 1045. |
| P13 | **Closed** | Temporary fixtures, their replacement tasks, first-use ports and `Party` fields are explicit. Deferred checks are assigned to reachable checkpoints. Plan 195, 220, 241–264, 926, 1025. |
| P14 | **Closed** | The design amendment preserves the rolling window, room scope, combined requests, multiple pages and request order. Plan 280. |
| P15 | **Closed** | Playback comparison explicitly excludes startup acknowledgement and position corrections. Plan 188, 860–874. |

## Retained findings

### P10 — Major — Interrupted closing is not tested against the still-paired player

**Evidence:** Plan 411–420, 568–586. Spec 49–52, 66, 71.

**Trigger:** Replacement or unpairing stops after the room saves `isClosing`, before the Registry changes the pairing.

At that point `isFormer()` is false, so line 573 skips the report. The test advances the clock, completes cleanup and retries the action before checking again. A defect accepting reports during closing can escape this test.

The ordinary ending interruption loop also checks storage cleanup alone.

**Smallest fix:** At every interruption point, exercise the captured player source against a separately restored copy. Expect acceptance while the original room remains live and rejection once closing begins. Preserve the independent wake-up-only recovery check.

### P11 — Major — The command inversion scenario cannot execute as written

**Evidence:** Plan 926, 1032–1045. Spec 93, 97.

**Trigger:** The Builder follows Task 16's scenario and reverses its neighbouring playback commands.

The scenario contains no skip or volume change. A ends naturally. Adding a skip only to the reversed-delivery variant also changes the log, contradicting the instruction to compare identical event types across runs.

Task 13 checks command contents but does not independently exercise reversed delivery.

**Smallest fix:** Give Task 13 a standalone player-stand-in test that skips A to B, changes volume, delivers the newer command first and duplicates both. Assert B starts once at the new volume. Keep Task 16's original trace consistent across variants.

## New findings

### P16 — Major — The fixed member view cannot express required action availability

**Evidence:** Plan 278, 602–611. Design 184. Spec 79. `permissions.ts:16–34`, `voting.ts:43–62`, `room.ts:159–164,207–225`.

**Trigger:** One guest joins a playing room. `actionsOf("guest")` includes voting, but the view supplies no indication that there are too few guests. The design requires the page to replace the vote button with a note asking the owner.

The same projection gives `PlayView` a `canRemove` field derived from `mayRemove`, although only waiting entries can be removed.

I reproduced both discrepancies against the actual domain. The guest passes the role-level voting and removal checks, while the corresponding actions return `too-few-guests` and `not-waiting`.

**Smallest fix:** Project the additional vote availability information needed by the page using domain eligibility. Set `canRemove` to false for the current play. Test both through public views.

### P17 — Minor — A stale start settlement can release a published room

**Evidence:** Plan 448, 452–456. Spec 48, 52, 68.

**Trigger:** An interrupted reservation reaches its recovery alarm while the owner retries. Alarm settlement observes no room. The retry creates and publishes it before the alarm's Registry save. That stale settlement can then release the published room.

This requires an interruption followed by a narrowly timed retry.

**Smallest fix:** Require settlement's Registry save to verify that the same reservation is still pending before releasing it based on an earlier absence observation. A completed publication must survive a stale settlement.

## Judgment

**13 previous findings closed. Three majors and one minor remain open.**

The accepted specification requires no change. The remaining corrections belong in the implementation plan. No repository changes were made.

PLAN VERDICT: CHANGES REQUIRED ccc47aebb3c56185985bd3fde56a094317b60c9b2a69c7fcb3a2cd3599eb149f