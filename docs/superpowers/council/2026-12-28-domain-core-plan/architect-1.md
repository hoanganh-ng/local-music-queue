# System Architect, plan stage, round 1

Reviewed: `original.md` (db181ce5...). Revised: `plan-r1.md`, sha256 `f03972f0ef1d5c9207db0abdea4889c047d6514d5920c9e12d355797f86228c5`.

## Spec delta

**CONFIRMED** for `spec.md` sha256 `98be810d411b910a33e61ca4c5b4147717e573a32636d1df96de72b26b8b3ec2`. I regenerated the diff against the accepted `spec-r1.md`: apart from file paths in the header it equals `spec-delta.diff`. The 7.3 text is word for word what I proposed for spec C7. The rest is the status line, the core-first build order, and step numbers that follow from it. `spec.md` is identical to the file in `docs/superpowers/specs/`.

## Findings

| ID | Disposition | Reason and change |
|---|---|---|
| C1 | ACCEPT | A refusal cannot also count the attempt. `pair` and `findRoom` now only check; the use case calls `recordWrongCode`. Limits moved from `Pairings` and `OpenRooms` up to `Registry`, so those two lose a duty. The same fault was hidden elsewhere: `claim` dropped expired codes even when refusing. Fixed and tested. |
| C2 | REFINE | Attempts are counted by an opaque `AttemptKey` made by the caller. I did not add an expiry action or alarm: failures stop counting after 10 minutes and are removed at the next wrong code of that kind. What lingers is not an account ID (RP5). Keeping attempts only in memory would be simpler, but the spec says Registry state must survive unloading. |
| C3 | ACCEPT | The test contradicted 7.7. A closed vote now ignores arrivals and refuses choices, whether it closed by majority or by time, so `countGuest` takes `now`. |
| C4 | REFINE | Solved together with C5 by one saved field, `askedPick`. An unanswered or fruitless request stays recorded, so no other pick is wanted until a person adds a song. No separate failed state and no "pick failed" call. |
| C5 | REFINE | A pick is named when asked for (`askAutoPick(id)`), and only that name is accepted back. A person's song forgets it. This is how plays already work, so no generation counter. It also stops several lookups running at once, and stops callers taking seeds through a "reading only" getter. |
| C6 | REFINE | History is now recorded on confirmed start, and the current song is excluded separately. The proposed fix alone creates a new fault: an unplayable first candidate would be chosen again after every failure until the room pauses itself. A failed song is therefore recorded as rejected. This follows the spec: 7.9 says a failed song is "skipped automatically" and 7.6 never picks one skipped in this room. |
| C7 | ACCEPT | `noteActivity` is the only source of activity; actions no longer touch it. This also fixes a second deviation: `arrive` counted a page reconnecting by itself, which is not "opening or returning to the page". |
| C8 | REFINE | See below. |
| C9 | REFINE | `tick` applies overdue items by deadline; a fixed order settles only equal deadlines. Actions do not settle time themselves, because a refused action would then change the room. Instead every event runs `tick` first, a contract the use case plan implements in one place. |
| C10 | ACCEPT | All listed assertions added, plus round trips for the five named classes and the `nothing-playing` refusals. To keep a paused starting song's deadline, `PlaySnapshot` now stores `startDeadline` instead of `status`. |
| C11 | ACCEPT | Task 1 is exempt from `pnpm check`. The plan creating the first app must widen both checks and prove the rules by relative path and by package name. |
| C12 | ACCEPT | Elapsed time is labelled an estimate. The 5-second decision uses three gaps between two consecutive songs, timed by stopwatch. |

### C8 in detail

Accepted: mutable objects behind getters. The getters are removed. `Room` offers `toSnapshot()`, `roleOf` and `findWaiting`, and `startNext` returns plain data.

Defended: loading live state as a whole. The rule protects stored rows read and CPU per event. Spec section 9 explains it in the next sentences: keep live state compact, and read the log only when someone opens the page. The log is already outside `Room`.

- **Rows.** Cloudflare's pricing page counts rows for SQLite storage and gives no row-size unit for it. The whole live state can be one row, or five or so. The spec's own estimate allows 30 rows read per event. Splitting state for partial loading would raise rows read and written, not lower them.
- **Size.** In my throwaway model, 20 guests with 5 waiting songs each and long titles make 32 KB; 50 such guests make 80 KB. The documented row limit is far above that.
- **CPU.** Parse, restore and save took about 0.12 ms and 0.24 ms on this machine. This is an indication, not a Cloudflare measurement.
- **Cost of the alternative.** A partly loaded `Room` needs a "not loaded" case in every method and a per-action list of parts, which is a permanent source of bugs.

The contract is therefore: one compact snapshot, never containing the log, small enough for one row, with a size test of 50,000 characters for a full party. Each class can still be restored alone, so a later split stays possible. I read this as satisfying the approved rule, so no rule change is requested. The real usage stays unproven until build step 4 (RP3).

## Suggested cuts

| Cut | Answer |
|---|---|
| Exporting everything from the package root | ACCEPT, and further: nothing consumes `index.ts` yet, so it and `exports` wait for the first app. |
| Moving `tick` rules when `room.ts` nears 300 lines | ACCEPT. `room-schedule.ts` has its own purpose from the start: what falls due and when. |
| Never re-offering an auto pick the owner removed | DEFEND. The mix still lists it, and the first suitable song is chosen, so it would return at once and the owner's right to remove any waiting song (7.4) would have no effect. The plan now states this reason. |
| Ban on circular imports | ACCEPT. It is not an approved rule. Removed. |

## Residuals

| ID | Answer |
|---|---|
| RP1 | Closed: Task 1 names the arm64 downloads, as the spec supports both processors. |
| RP2 | Accepted by the Architect. Unknown length cannot be shown to be under 10 minutes. |
| RP3 | Not a residual. Evidence is due in Task 1 and build step 4. |
| RP4 (new) | Accepted by the Architect. A pick lost to an unanswered lookup, or to auto queue going off or resting within those few seconds, leaves the room quiet until someone adds a song. |
| RP5 (new) | Accepted by the Architect. Old attempt keys may stay stored until the next wrong code. |

## Other changes

- `setVolume` returns no events, because the log does not record volume.
- Switching auto queue to its current state returns no events.
- The plan lists its residuals and the two duties it leaves to the use case plan.

## Checks done

I built a throwaway model in `/tmp/claude-1000/s/946735446994/scratchpad/architect-r1/`, with test helpers written from the plan's descriptions. I extracted the plan's test blocks from `plan-r1.md` and ran them: all pass, and all type-check under the plan's strict settings. The Task 11 evening test, which the plan gives partly in words, was written out and passes. The plan's layer rules, without the circular rule, report no violation on that model, and its `room.ts` is 279 non-blank lines after formatting, so it fits but with little room. This shows the tests and signatures agree with each other; it is not product code or evidence about the later build. Task 1 was not run; I only confirmed that both arm64 download links exist.

## Questions for the Product Owner

None. No finding needs the spec or an approved rule changed.
