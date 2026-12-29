# System Architect, plan stage, round 2

Reviewed: `plan-r1.md` and `challenger-2.md`. Revised: `plan-r2.md`, sha256 `9b310362cdfd4472b7f03f5133ba6d4808ef1398cfbae724367a2c7dfe8a7d14`.

## Spec change

**CONFIRMED** for `spec-r2.md`, sha256 `aa08fd3612e07afbb8f4c4a08024eb99250d97291068714c930c87850858ba05`. It differs from `spec.md` in one bullet of section 9. That bullet now holds the sentence the Product Owner approved. "Keep live state compact" is gone, replaced by "one small record", and "Read the activity log only when" became "Read the log only when", with the same meaning. The design file in `docs/superpowers/specs/` is identical to `spec-r2.md`, and `docs/ARCHITECTURE.md` carries the same sentence. Both edits are uncommitted.

## Dispositions

| ID | Disposition | Reason and change |
|---|---|---|
| C8 | DEFEND WITH EVIDENCE | The Challenger was right that the old wording did not clearly allow this. The Product Owner has now decided: a room's live state is one small record, loaded and saved together. The contract stays. Its paragraph follows the new rule, no longer quotes the old one, and no longer suggests one row per field. |
| C13 | ACCEPT | Every offer while auto queue is off or resting is `not-needed` and changes nothing, so `askedPick` stays. Turning auto queue back on, or waking it, does not ask again; a person adding a song does. This is RP4, it matches "goes quiet until someone adds a song" in 7.6, and it needs no new state. |

Clearing `askedPick` instead was rejected: a refusal must not change the room, and clearing it on switch-off or rest would let a failed pick be retried without anyone adding a song.

## What changed

- Task 9, "One small record" paragraph: reworded as above.
- Task 9, auto pick rule: states the refusal while off or resting, and what follows.
- Task 9, song tests: one new test with two cases, switched off and rested. Each checks the refusal, an unchanged room, an empty queue, and quiet after a restore until a person adds a song.
- Task 9, room size test: also asserts 100 waiting songs. This settles the Challenger's deferred note.

Residuals are unchanged: RP2, RP4 and RP5 accepted by the Architect, RP1 closed, RP3 evidence pending.

## Checks done

The throwaway model was **not** rerun. Its folder still exists, but this session was told to stop using that scratch directory. I traced the changed tests by hand against the signatures and rules in `plan-r2.md`:

- **Switched off:** song a gives the seed and x is asked for. After switch-off the offer is refused, with nothing waiting. After the restore and switch-on, x is still recorded, so no pick is wanted. Song b clears it, and once b starts nothing waits, so a pick is wanted.
- **Rested:** the same, with `tick` at 3 hours. Song a is already playing, so rest is the only thing due; room end is at 12 hours.
- **Size:** 20 guests with 5 different songs each stay within the limit of 5, so all 100 are accepted.

The round 1 run covered every other test block, and those are unchanged. The new test itself has never been executed.

## Questions for the Product Owner

None.

System Architect: ACCEPTED plan 9b310362cdfd4472b7f03f5133ba6d4808ef1398cfbae724367a2c7dfe8a7d14 spec aa08fd3612e07afbb8f4c4a08024eb99250d97291068714c930c87850858ba05
