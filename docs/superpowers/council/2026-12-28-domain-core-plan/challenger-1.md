## Overall opinion

**UNRESOLVED — round 1.** The domain decomposition is reasonable, and the plan follows the requested core-first direction. I would retain the entities, deterministic time inputs, typed outcomes and separate activity log.

I would withhold acceptance because several tests require behavior that conflicts with the approved rules. Other interfaces lose information needed to enforce those rules after restoration, particularly around auto picks, voting and rate limiting.

The largest architectural concern is that `Room` requires its entire snapshot for every operation. The individual snapshots are useful, but the public contract does not yet support the selective loading required by the architecture.

I verified both supplied digests against local commit `fcbbae4`, the previous accepted spec digest and the complete delta. GitHub was inaccessible, so remote verification remains outstanding. This was a read-only review. No planned tests were executed.

## Part A — Spec delta

**SPEC DELTA: CONFIRMED 98be810d411b910a33e61ca4c5b4147717e573a32636d1df96de72b26b8b3ec2**

- The offline-ending clarification matches the Architect’s proposed C7 disposition exactly. **C7 closed.**
- The revised build order implements the Product Owner’s direction and preserves the playback and usage checks.
- The mockup approval references follow the revised numbering.
- The remaining change records approval status.

No additional behavioral changes were found.

## Part B — Findings

### C1 — Blocker · Rate limiting contradicts refusal immutability

**Trigger:** Any person enters an incorrect pairing or room code.

**Evidence:** Task 10, `stops guessing even when a later guess is right` and `stops guessing room codes after 10 wrong ones`. Both require failed calls to mutate the enclosing object’s attempt history. Global Constraints and `ARCHITECTURE.md` require refused methods to leave their object unchanged.

**Smallest fix:** Separate checking a code from recording a failed attempt. Make the latter an explicit successful action against `AttemptLimit`. Test refusal immutability and persistence of the separately recorded failures.

### C2 — Major · Registry retains forbidden account identities

**Trigger:** An ordinary guest mistypes a room code or an unpaired person enters a wrong pairing code.

**Evidence:** Task 10, `forgets old failures`. Both Registry snapshots persist `PersonId` for unsuccessful attempts. Spec §7.1 permits Registry account IDs only for paired owners or owners with open rooms. Cleanup also depends on another failure occurring.

**Smallest fix:** Define a separate opaque rate-limit key supplied by the caller, with explicit expiration. Keep raw account IDs out of these attempt snapshots.

### C3 — Major · A closed vote can reopen

**Trigger:** Three of five guests vote Skip, then another guest arrives.

**Evidence:** Task 7, `guests arriving during the vote raise the count, once each`, explicitly expects the result to change from `skip` back to `open`. Spec §7.7 requires immediate closure once the majority passes.

**Smallest fix:** Test arrivals before the decisive vote. Add a separate assertion that a decisive vote cannot reopen or accept further choices. Preserve Task 9’s immediate settlement.

### C4 — Major · Failed auto picking has no durable quiet state

**Trigger:** A mix lookup fails or returns no suitable candidates.

**Evidence:** Task 9, `does not offer a removed auto pick again` and `wants an auto pick only when nothing waits and it has a seed`. `nothing-suitable` is a refusal, leaving the same seed and eligibility intact. `RoomSnapshot` cannot record that picking failed. Spec §7.6 requires silence until someone adds a song.

**Smallest fix:** Add a persisted failed-pick state and an explicit action recording unsuccessful lookup or selection. Clear it on a successful person-added song. Test restoration and unrelated activity while quiet.

### C5 — Major · Late auto picks can survive an intervening addition

**Trigger:** Someone adds a song during a pending mix lookup. That song starts before the lookup returns.

**Evidence:** Task 9, `discards a pick that arrives after a person added a song`, checks only while the added song remains waiting. Once it starts, `wantsAutoPick` can become true again. `offerAutoPick` receives no evidence identifying the original request.

**Smallest fix:** Associate a pending pick with a generation invalidated by a successful human addition. Test the delayed response after the added song has started, including restoration.

### C6 — Major · Recent history counts requests as played songs

**Trigger:** Following 50 successfully played songs, the next song fails before producing sound.

**Evidence:** Task 6, `avoids the last 50 songs played, then forgets the oldest`, exercises `recordRequested`. Implementation step 3 records history in `startNext`. The unsuccessful request evicts a genuinely played song, making it eligible prematurely under §7.6.

**Smallest fix:** Record recent playback on confirmed start. Exclude the current starting song separately when selecting candidates. Test that failed starts do not displace played songs.

### C7 — Major · Human activity is narrower than the approved definition

**Trigger:** Someone searches, attempts to add a sixth song, or performs another refused action during an otherwise quiet period.

**Evidence:** Task 9, `rests auto queue after 3 quiet hours and wakes on activity` and `a refused action changes no songs`. The plan explicitly excludes refusals from activity and provides no independent activity action for searches. Spec §7.6 includes anyone doing anything on the page.

**Smallest fix:** Introduce an explicit human-activity action, separate from the potentially refused operation. Test the three-hour and twelve-hour deadlines after a search and a refusal.

### C8 — Major · Room requires whole-state restoration

**Trigger:** Every small event following an unload, including a volume change or a player position correction.

**Evidence:** Task 9, `survives being saved and restored mid-song`, and Task 11, `an evening plays through, with the room unloaded before every step`. `Room.restore` requires all members, queue entries, history, voting and settings. `Room` also exposes mutable child objects through getters described as read-only.

The separate log is appropriate. The remaining contract still conflicts with the architecture’s selective-loading requirement. History and membership can grow throughout a room’s lifetime.

**Smallest fix:** Retain the individual snapshots. Define which existing components each action needs and permit those actions without reconstructing unrelated state. Expose read-only views where mutation belongs exclusively to `Room`. Add one selective-restoration test for a small action.

No storage schema or Cloudflare adapter is needed at this stage. The actual usage budget remains unproven until measurement.

### C9 — Major · Deadline ordering depends on alarm punctuality

**Trigger:** A guest arrives after voting has expired but before the alarm is processed, or a delayed alarm covers both a vote deadline and a later start timeout.

**Evidence:** Task 9, `wakes for a running vote`, `fails a song that does not start within 60 seconds` and `ticking twice does no harm`. The plan processes timeout before vote regardless of their actual deadlines. Ordinary actions do not first settle overdue transitions.

For example, a passing vote due at second 50 can be cancelled by a start timeout due at second 60 when both are processed at second 61.

**Smallest fix:** Apply overdue transitions in chronological order before accepting subsequent actions. Specify precedence only for equal deadlines. Test both delayed-alarm examples.

### C10 — Major · Required domain tests are missing

**Trigger:** Normal owner controls, voting, reconnects and entity restoration.

**Evidence:** `TESTING.md` requires every domain rule and refusal. The following material gaps remain.

| Task | Existing test or interface | Missing assertion |
|---|---|---|
| 4 | `refuses a sixth waiting song from the same person` | Limit takes precedence over duplicate when both apply |
| 5 | `must start within 60 seconds` | Pausing a starting play and restoring it preserves the original deadline |
| 6 | `rotates seeds among people's songs` | Sixth seed evicts the oldest and rotation survives restoration |
| 6 | `pause`, `resume` | Repeated pause and resume refusals leave state unchanged |
| 7 | `a changed vote is counted once` | A previously uncounted voter increases the denominator exactly once |
| 9 | `a vote about an ended song never touches the next one` | Failure and direct skip also cancel the vote |
| 9 | `tells everyone when it pauses after failures` | Adding remains possible while paused, and Resume permits the next song |
| 10 | `needs a paired player that is online` | Existing room wins over offline status |
| 10 | `offerCode` | Already-paired player and occupied pairing code refusals |

**Smallest fix:** Add these assertions to their existing entity tasks. Apply the global round-trip requirement explicitly to `PlayHistory`, `SkipVote`, `AttemptLimit`, `Pairings` and `OpenRooms`.

### C11 — Minor · Task ordering and automatic checks

**Trigger:** The Builder follows the plan literally.

**Evidence:** Global Constraints require `pnpm check` after every task, including Task 1, before Task 2 creates it. Task 2’s `check:layers` examines `packages` only, although the configuration declares app rules. The supplied scratch evidence covers relative app imports only.

**Smallest fix:** Exempt the documentation-only Task 1. Require the first app task to expand the checked paths and prove both relative and workspace-package imports.

### C12 — Minor · Playback measurement overstates what it proves

**Trigger:** Every Task 1 playback measurement.

**Evidence:** Task 1, Step 4, treats elapsed process time minus ten seconds as inter-song silence. This includes startup and shutdown overhead and does not directly measure the interval between two audible songs.

**Smallest fix:** Label this measurement as an estimate. Record at least one directly observed consecutive-song gap before using the five-second threshold for a design decision.

## What I would cut

- The requirement to export every domain implementation from the package root in Task 11. Export only what the next layer consumes.
- The instruction to relocate `tick` rules when `room.ts` approaches 300 lines. Split by responsibility, as the conventions already require.
- The rule rejecting an owner-removed auto pick for the entire room unless explicitly justified. Spec §7.6 permanently excludes skipped songs. Removal before playback is a different action.
- The unconditional prohibition on circular dependencies as an additional acceptance rule unless separately approved. The existing inward dependency rules already cover the required architectural boundaries.

## Residual candidates

| ID | Trigger and impact | Status |
|---|---|---|
| RP1 | Task 1 assumes Debian-compatible x86_64 Linux. An arm64 speaker requires different binaries. | Candidate, unaccepted |
| RP2 | Unknown-duration auto candidates are excluded conservatively and can reduce available picks. | Candidate, unaccepted |
| RP3 | Real playback and measured Cloudflare usage remain unknown until their scheduled checks. | Evidence pending at the appropriate stages |

Spec residuals **R1–R4 and RC1–RC3 remain closed** under their existing acceptance. No new Product Owner decision is required to resolve the major findings. They can be addressed within the confirmed specification.

Architecture Challenger: NOT ACCEPTED plan db181ce5ba2a008df1e8a265f2e8034882f6f869ae3ff13e9b6be0e670eacbbc spec 98be810d411b910a33e61ca4c5b4147717e573a32636d1df96de72b26b8b3ec2