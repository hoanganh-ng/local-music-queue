SPEC VERDICT: ACCEPTED 03db76847fc64bbd1ff2acf9cf66c7fc87110ce07623a31746bb56b0a2212d0f

Both digests verified. The r4–r5 diff contains only the agreed S10 clarification. The specification matches r5 byte for byte.

Live GitHub access was unavailable. I verified the local domain and governing documents against cached `origin/dev` at `a10d58f`. I reviewed the supplied plan independently of the prototype claim.

## Plan findings

All inventory IDs appear in the file map. Several required proofs are missing, and some fixed contracts produce incorrect behaviour.

### P1 — Major — A returning loading play can lose its deadline

**Evidence:** Plan 499, 760, 819. Spec 105–107. `playback.ts:83–88`, `play.ts:74–87`.

**Trigger:** A previously confirmed song is loading again when its player reconnects. Passing its ID to `playerReturned` calls `renewRequest`, which preserves a null deadline. The song can remain stuck indefinitely.

I reproduced this against the actual domain. After 60 seconds the play remained current with no deadline. Passing null instead established the deadline and produced the expected timeout.

**Smallest fix:** Distinguish a loading return of a previously confirmed play from an uninterrupted confirmed play. Use the existing restart path when a fresh deadline is needed. Test both loading histories.

### P2 — Major — Repeated position reports can rewind playback

**Evidence:** Plan 759, 819. `room.ts:285–288`, `play.ts:118–123`. Architecture 77.

**Trigger:** The same current connection delivers the same position report twice, ten seconds apart. Both pass the proposed source and play checks.

I reproduced the calculated position falling from 20 seconds to 10 seconds on redelivery.

**Smallest fix:** Give position reports an ordering identity within their connection and play, or establish an equivalent verified boundary guarantee. Test duplicate and older reports for the same current play.

### P3 — Major — Existing-room lookup can return an ended room

**Evidence:** Plan 177, 390, 442–446, 497. Spec 49, 68–71. `registry.ts:111–114`.

**Trigger:** The owner ends a room. Its closing save succeeds, but Registry release fails. The owner immediately taps Start again. The Registry still contains the room, and Task 5 returns it immediately.

The same problem occurs when expiry is due but its alarm has not run.

**Smallest fix:** Establish that an existing room is live before returning it as usable. Finish pending closure or expiry and retry the start as appropriate. Cover both paths, including player routing during cleanup.

### P4 — Major — Start confuses committed publication with failed notification

**Evidence:** Plan 444–446. Spec 41, 68.

**Trigger:** The Registry successfully publishes the room and removes its `starting` entry. Sending `go-to-room` then fails. Task 5 says step 3 failure returns `start-failed` and its wake-up repeats the step, but that wake-up has already been removed.

**Smallest fix:** Separate successful settlement from best-effort notification. Preserve the committed result on notification failure and prove recovery through A5.

### P5 — Major — Request timestamps cannot establish which search was asked last

**Evidence:** Plan 42–58, 632, 643–652, 961–968. Spec 24, 90.

**Trigger:** Two searches by one person are accepted in the same millisecond. Their `askedAt` values are identical. The prescribed comparison cannot determine which result set should remain selectable. The whole-party scenario can encounter this with its unchanged fake clock.

**Smallest fix:** Preserve acceptance order independently of equal clock readings. Test same-time requests with both reply orders.

### P6 — Major — Retained private results have no recovery path

**Evidence:** Plan 119–125, 566–584, 632, 677. Spec 41, 90–91.

**Trigger:** A search succeeds after its asking tab closes, or delivery to that tab fails. The result set is saved, but none of the defined actions gives the returning requester access to it. Public views correctly exclude search results.

**Smallest fix:** Specify requester-only recovery of the retained result set on an authorized return or through a private read action. Prove that another member cannot retrieve it.

### P7 — Major — Link resolution does not enforce the selected video

**Evidence:** Plan 42–49, 630–634. Spec 23, 89–91. Design 149.

**Trigger:** A link lookup receives multiple videos or a different video from the one requested. The pending record contains no requested video ID, and `receiveLookup` accepts the same array shape as an ordinary search.

**Smallest fix:** Preserve the requested video ID for link lookups and require exactly its corresponding result. Test mismatched and multiple-result replies. URL parsing stays outside core.

### P8 — Major — Permission projection violates the web boundary

**Evidence:** Plan 569–583. Spec 79. Architecture 21–23. `permissions.ts:16–34`.

**Trigger:** Implementing the instruction that pages derive buttons from `isAllowed(role, ...)` requires a runtime core import into `apps/web`, which the repository automatically prohibits. Reimplementing the permission table in the page would duplicate product rules.

**Smallest fix:** Project permitted actions into the member view from core. Keep screen access separate and add the required proof that a view-only connection cannot mutate a room.

### P9 — Major — Returned views can precede advancement

**Evidence:** Plan 151–153, 175–185, 566–570. Spec 37–41, 77–81.

**Trigger:** A member reconnects when a vote is overdue and passes. `tick` removes the current play. The action constructs its return view before step 5 starts the next waiting song. The returned view can disagree with the committed room.

**Smallest fix:** Specify that response views are projected from the final state after resulting work. Test a return that settles an overdue vote and advances playback in the same event.

### P10 — Major — The interruption harness does not prove the required lifecycle guarantees

**Evidence:** Plan 206–211, 393–429, 462–487, 534–559. Spec 48–54, 71.

**Trigger:** Interruption occurs after a successful save and before its following send. `stopAfter` rejects subsequent store calls but allows non-store operations to continue. Consequently, the closing test can send successfully even when the intended interruption should precede that send.

The replacement test also retries the owner action before checking alarm-only recovery. Unpairing lacks the equivalent interruption matrix. Former-player reports are checked only in the already-unpaired branch.

**Smallest fix:** Make interruption stop execution at observable boundaries, including before delivery. Exercise start, end, replacement and unpairing at every step. Restore and run saved wake-ups before any deliberate retry. Check former-player authority at each boundary and preservation of a newer room.

### P11 — Major — Required playback and recovery proofs are absent

**Evidence:** Plan 780–819, 834–857, 976. Spec 93–97, 105–107.

The following required cases are not established by the proposed checks.

| Trigger | Missing assertion |
|---|---|
| Volume overtakes the preceding skip | The intended successor starts exactly once at the new volume, including duplicate deliveries. |
| A paused song remains loaded through disconnection | It remains paused at the reported position without another start deadline or start log. |
| Owner pauses or resumes while offline | Each change reaches the returning player. |
| Player restarts while paused | The remembered position and pause survive the renewed request. |
| Restart receives no acknowledgement | The renewed deadline actually fails the play. |

The existing reversed A/B delivery exercise does not reproduce the accepted S9 regression. The paused-report test at lines 780–790 has an unpaused room and changes only volume.

**Smallest fix:** Add these explicit test titles and expected outcomes to Tasks 12–13 and 16. Full test bodies are unnecessary.

### P12 — Major — Several other mandatory proofs remain uncovered

**Evidence:** Plan 292–301, 451–461, 623, 677, 888–897, 925–956, 961–976. Spec 71, 83, 97, 107, 117, 121.

| Trigger | Smallest additional check |
|---|---|
| First player handoff | Search is refused before connection, then ordinary search and add play after connection. |
| A dead page during delivery | Another live page actually receives its changed view. The existing test checks the player only. |
| A stale ballot arrives during the next play's vote | The new vote is unaffected. The existing test has no second vote. |
| A mix fails or expires | A subsequent human addition restores eligibility and produces exactly one new lookup. |
| Whole-party replay | Assert private reply recipients, absence of cross-room deliveries and unchanged activity during background traffic. |

These are acceptance requirements, including ordinary single-actor recovery paths.

### P13 — Major — Task checkpoints depend on later tasks

**Evidence:** Plan 213–228, 237–250, 253, 284, 295, 723, 752.

**Trigger:** The Builder follows the required green-checkpoint sequence. Task 2 calls `p.join`, whose public actions arrive in Task 8. Task 10 requires a paused-room test before Task 13 supplies pause. Task 11 requires automatic picks before Task 15 supplies their public creation path.

The `Party` contract also omits the publicly accessed `world` and `room` properties.

**Smallest fix:** Declare those properties, identify temporary fixture setup explicitly where permitted, and move tests requiring later public actions to their first reachable checkpoint. Introduce Registry and waiting-player ports at their first real use, as required by spec 30.

### P14 — Minor — The design update loses approved distinctions

**Evidence:** Plan 266. Spec 21–26.

**Trigger:** A later reader implements the design's abbreviated wording as a fixed-minute limit or interprets newest results by answer order.

**Smallest fix:** Preserve rolling-window, per-room, combined-across-tabs and asked-last semantics in the proposed design update.

### P15 — Minor — The playback change comparison is ambiguous

**Evidence:** Plan 182, 759. Spec 93–94. `play.ts:63–68,118–123`.

**Trigger:** The Builder compares whole play snapshots. Successful startup and position corrections change the snapshot and can generate unnecessary playback commands.

**Smallest fix:** Define the comparison in terms of wanted playback changes and explicit reconciliation. Assert that ordinary progress corrections do not generate commands.

## Judgment

**Zero blockers, thirteen majors, two minors.**

No specification change is required. The findings can be resolved within the accepted specification and existing domain. Accepted residuals remain closed.

The prototype claim does not establish the missing acceptance cases or the staged task dependencies. I made no repository changes.

PLAN VERDICT: CHANGES REQUIRED 4f9a928c84c7b128fe9cfae54ff84ad6b6e56bf52a38ecc10835e4bdca501dca