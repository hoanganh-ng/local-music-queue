# Sleeping rooms, plan challenge 3

**Accepted.** All four remaining findings close. One minor rollout instruction can be simplified. No design change is needed.

I compared [round 3](plan-r3.md) with [round 2](plan-r2.md) and the [architect’s answers](architect-2.md) against [design sections 4 and 7](../../specs/2027-01-02-sleeping-rooms-design.md) and the code at `358daf44`. R3 line numbers refer to the reviewed snapshot.

| ID | Decision | Reason |
|---|---|---|
| P4 | CLOSED | Every mutating page command keeps the turn of the original action through retry. Missing means 1. The Room compares after passing time and before recording activity. A pre-deploy tab replaying a removal can change neither sleep 2 nor open turn 3. Both cases are tested (R3 146, 174–175, 189, 205–206, 362, 379). |
| P6 | CLOSED | Publication moves the room into `telling` while leaving it routable. A stop before the send now leaves a saved retry. The stop test connects the waiting player only on the notice and checks one play (R3 260–261, 275–279). That exercises the separate save and send in `packages/core/test/usecases/world.ts:118–123,198–211`. I read the turn check in R3 7 and 260 as applying to notice cleanup too, so a late completion can clear only its own turn. |
| P7 | CLOSED | The rollout checks activity and separately requires a connected speaker or at least a day before the displayed deadline. Switches wait for deployment to finish (R3 43, 436). The live warning uses the earlier of the two deadlines (`packages/core/src/domain/room-schedule.ts:10–18`, `apps/web/src/room-warnings.tsx:29–33,51–55`). |
| P13 | CLOSED | Wake clears both the previous player and `holdsPlace` in the acceptance save. A late sleep acknowledgement cannot overwrite the new turn. The test delays the reply after the Registry has saved and checks which connection receives playback (R3 180–182, 257, 287). |

## P14 · Minor · Empty rooms have no volume slider

R3 436 now calls for a volume change in every open room. Whenever the owner checks a room with no current song, the page omits that control (`apps/web/src/owner-controls.tsx:15–18,37–44`).

**Smallest fix.** Drop the volume change. Deliberately reopen each room and wait for its live view, then apply the speaker and deadline check as written. A deliberate visit already counts as activity. An automatic reconnect does not (`packages/core/src/usecases/connect-member.ts:29–36`, `packages/core/test/usecases/join-room.test.ts:299–309`).

VERDICT: ACCEPTED c0c20f5180d891f5499bce7f3b439d5c07bbfe4747cc158bf7b04a58d19e3c00
