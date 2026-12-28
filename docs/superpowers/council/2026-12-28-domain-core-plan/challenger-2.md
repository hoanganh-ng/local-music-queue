## Overall opinion

**UNRESOLVED — round 2.** Eleven of the twelve original findings are closed. The revised plan substantially improves refusal semantics, persistence, voting, activity tracking and deadline ordering.

C8 remains major. The compact snapshot is a plausible storage optimization, but mandating whole-state restoration for every event conflicts with the approved architecture. The reported measurements support feasibility without resolving that conflict.

One new minor finding concerns outstanding auto-pick responses.

I verified both supplied digests, the original plan digest and the frozen spec against local commit `fcbbae4`. GitHub verification was unavailable. I mentally traced the revised tests and treated the Architect’s throwaway model results solely as reported consistency evidence. No files were modified or tests executed.

## Closures

| ID | Status | Reason |
|---|---|---|
| C1 | **CLOSED** | Explicit failure recording preserves refusal immutability. Expired pairing codes are also handled correctly. |
| C2 | **CLOSED** | Opaque attempt keys remove account IDs from failure records. The remaining retention concern is covered by RP5. |
| C3 | **CLOSED** | Arrival and voting tests now preserve both early and timed closure. |
| C4 | **CLOSED** | Persisted `askedPick` prevents another lookup after failure until a person adds a song. |
| C5 | **CLOSED** | Request identity survives restoration. An intervening addition invalidates the earlier request, including after the added song starts. |
| C6 | **CLOSED** | Confirmed starts populate recent history. Failed songs are separately rejected, consistent with §7.9. |
| C7 | **CLOSED** | Explicit `noteActivity` covers searches and refusals while excluding automatic reconnects. |
| C8 | **RETAINED — major** | Mutable getters are resolved. Mandatory whole-state loading remains inconsistent with the approved selective-loading rules. |
| C9 | **CLOSED** | Chronological settlement and the caller’s mandatory `tick` preserve deadline ordering without mutating refusals. Both delayed-alarm examples work. |
| C10 | **CLOSED** | The identified assertions and five missing restoration tests are present. |
| C11 | **CLOSED** | Task 1 is exempt. The first app plan inherits explicit checks for relative and package imports. |
| C12 | **CLOSED** | The decision now uses three directly observed consecutive-song gaps. |

### C8 — Whole-snapshot contract

**Trigger:** Every small event after unloading, including a position correction or volume change.

Task 9, lines 633–635, explicitly requires loading all live state. `docs/ARCHITECTURE.md` lines 55 and 60 independently require loading only what is needed and prohibit rereading a whole room for one small event.

The defense establishes that a representative snapshot can be inexpensive. It does not address why a position correction requires membership profiles, waiting songs and rejection history. The earlier project-rules C4 disposition also explicitly relied on selective loading.

**Smallest viable alternative:** Keep complete snapshots for reconstruction and the evening test. Remove the unconditional whole-load requirement. Define one narrow operation using independently restorable existing state, with a test demonstrating that an unrelated component is unnecessary. Preserve deadline settlement before that operation. No partially initialized `Room` or storage schema is required.

If mandatory whole-state loading is preferred, the approved architecture needs explicit reconsideration.

### Owner-removed auto pick

**Defense accepted.** Immediate reselection would defeat the owner’s removal action. Reusing the existing rejection history is proportionate and introduces no additional mechanism. People remain free to add that song themselves.

## New findings

### C13 — Minor · Outstanding pick after auto queue is disabled

**Trigger:** The owner switches auto queue off while a lookup is outstanding, and the player subsequently returns a suitable candidate.

Task 9 lines 697–701 describe matching the request ID and dropping a waiting pick. The revised test at line 720 covers an already delivered pick. It does not establish what happens to a matching response received while disabled or resting.

RP4 records the intended outcome, but the operative contract and tests should establish it.

**Smallest viable alternative:** Explicitly refuse offers while disabled or resting. Test `ask → switch off → offer` and `ask → rest → offer`, asserting an unchanged empty queue and the RP4 quiet behavior after restoration.

## Residuals

| ID | Disposition |
|---|---|
| RP1 | **Closed.** Task 1 includes both supported processor architectures. |
| RP2 | **Accepted by Architect.** Unknown-duration candidates are conservatively excluded from automatic selection. |
| RP3 | **Evidence pending.** Real playback and Cloudflare measurements remain scheduled acceptance checks. |
| RP4 | **Accepted by Architect.** A lost lookup can leave the room quiet until someone adds a song. C13 concerns enforcing that outcome. |
| RP5 | **Accepted by Architect.** Expired opaque keys may remain until the next failed attempt of that kind, without continuing to block anyone. |

Spec residuals R1–R4 and RC1–RC3 remain closed.

## Deferred notes

- The use-case plan must demonstrate mandatory event ordering, permission checks and separately persisted wrong-code attempts.
- The cloud plan must establish actual storage granularity, row accounting, hibernation and measured usage.
- The snapshot size test should assert that all 100 intended waiting entries were successfully added before checking serialized size.

Architecture Challenger: NOT ACCEPTED plan f03972f0ef1d5c9207db0abdea4889c047d6514d5920c9e12d355797f86228c5 spec 98be810d411b910a33e61ca4c5b4147717e573a32636d1df96de72b26b8b3ec2