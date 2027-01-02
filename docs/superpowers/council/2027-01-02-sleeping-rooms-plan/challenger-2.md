# Sleeping rooms, plan challenge 2

**Changes required.** Nine findings close. P4, P6 and P7 remain major. P13 is a new major introduced by retaining the player during sleep cleanup. All four fixes fit the frozen design.

I compared [round 1](plan-r1.md), [round 2](plan-r2.md) and the [architect’s answers](architect-1.md) against the [design](../../specs/2027-01-02-sleeping-rooms-design.md) and code at `7dbb518d`. R2 refers to the round 2 line numbers. Core source paths below are relative to `packages/core/src`.

## Round 1 decisions

| ID | Decision | Basis |
|---|---|---|
| P1 | CLOSED | Open 1, sleep 2 and reopened 3 are distinct. A bare End can only match the unchanged first opening. End checks after time passes and Unpair checks both objects (R2 174, 188, 206, 261, 290, 319). |
| P2 | CLOSED | The dialog retains both observations. Even without a conflict, only this request’s own successful sleep releases the source condition (R2 155, 254, 286, 340–344, 354, 394). |
| P3 | CLOSED | Reservation 3 shows sleep 2. A failed reservation settles to 4, fencing off late Wake 3. Only a matching Wake may help (R2 184, 257–258, 276–280). |
| P4 | RETAINED | An already loaded page still replays unversioned commands. |
| P5 | CLOSED | Settlement and due work carry the turn, and both lists protect retained rooms from orphan cleanup (R2 85, 258, 281–282). |
| P6 | RETAINED | Sleep and page recovery are covered. Publication can still strand the waiting speaker. |
| P7 | RETAINED | The literal due alarm is covered. The rollout procedure resets only one clock. |
| P8 | CLOSED | The stop test now records acceptance before advancing alarms, distinguishes the outcomes and checks playback. The switch test checks recovery before retry (R2 198–200, 272–277, 288). P6 concerns meeting that test. |
| P9 | CLOSED | Direct consumers move with each contract, including web requests in Task 3 and gallery support in Task 5 (R2 25, 112, 146, 224, 331). |
| P10 | CLOSED | The socket’s admission turn limits hello and the test now crosses a wake (R2 189, 291). |
| P11 | CLOSED | Either view counts as shown. The remembered-link test covers ending without rejoining (R2 358, 371). |
| P12 | CLOSED | The shared sign-in button carries the notice and both entry points are tested (R2 331, 361, 375). |

## P4 · Major · An old tab can replay a removal in turn 3

**Trigger.** A tab loaded before deployment loses its connection before its removal reaches the server. The owner switches away and back. On reconnect the same person sees the retained queue. This takes one lost connection, with no packet delayed across sleep.

**Evidence.** The ordering argument in `architect-1.md:10` concerns one socket. The old page queues the removal and sends it again on a fresh socket (`apps/web/src/page-actions.ts:120–127,226–234`, `apps/web/src/room-connection.ts:213–231`, `apps/web/test/room-connection.test.ts:467–482`). R2 357 and 374 fix newly loaded pages only. Only End carries a turn (R2 174). The retained entry still matches and the command can renew activity and delete it (`usecases/run-room-event.ts:46–58`, `usecases/remove-song.ts:13–22`, Design 135).

**Smallest fix.** Extend End’s turn convention to page mutations. Capture it when requested, treat missing as 1 and compare before activity. Replay a bare removal and a turn-1 removal against turn 3. Require unchanged queue and expiry, keeping same-turn retry.

## P6 · Major · The final Registry send is a separate stop

**Trigger.** One stop after publishing turn 3 and before notifying the connected waiting speaker. This is an explicit stop in R2 272–275 even without a network call between the steps.

**Evidence.** `usecases/settle-start.ts:15–28` removes the reservation before sending. `usecases/change-registry.ts:25–27` clears the last alarm. `packages/core/test/usecases/world.ts:118–123,198–211,241–260` can stop at that send. Advancing time then produces no notice. The waiting socket can answer keep-alives after unloading (`apps/cloud/test/pair-and-join.test.ts:115–122`). The player needs the reconnect instruction to enter the room (`apps/player/src/cloud-connection.ts:129–145,180–187`). R2 184 repairs page views only.

**Smallest fix.** Keep the published turn routable and its reconnect notice recoverable through the existing Registry alarm until sent. In the stop test let the waiting player reconnect only in response to that notice. An unconditional test connection would hide this failure.

## P7 · Major · Volume does not reset the speaker-away deadline

**Trigger.** At the one rollout, an open room’s speaker has been away just under three days. The owner changes volume as instructed. The old alarm can still delete the room during deployment (R2 43, 431, Design 141).

**Evidence.** `domain/room.ts:132–136,291–301` updates activity independently of player loss. `domain/room-schedule.ts:15–17,27–32` uses the earlier deadline. `packages/core/test/domain/room-time.test.ts:225–230` proves continued use cannot postpone the away deadline.

**Smallest fix.** Keep the manual rollout. Verify activity reached each room and the speaker is connected or its displayed end time safely clears the deployment window (`apps/web/src/room-warnings.tsx:29–33,51–55`). Otherwise reconnect and verify before deploying. Keep switches paused through rollout completion.

## P13 · Major · Wake can inherit the previous turn’s player

**Trigger.** Delay the reply to `sleepPlace(2)` after the Registry has freed the place. The speaker returns to waiting and the owner wakes the room before the reply arrives. One slow or interrupted acknowledgement suffices.

**Evidence.** R2 179–181 now retain the old player and `holdsPlace` until that reply. The turn-2 cleanup correctly cannot clear them in turn 3. R2 255 omits both from the acceptance save. They are outside the domain room (`ports/room-store.ts:34–40`). With the stale connection still present, the fresh play targets the former player and the page reports it online before hello (`usecases/room-work.ts:167–184`, `usecases/room-view.ts:92`). R2 282 can pass by delaying the request alone.

**Smallest fix.** Clear `holdsPlace` and set `player: null` in the same save that accepts Wake. Hold the reply after the Registry commit, wake, then release it. Check no playback goes to the old connection and only the new hello receives the fresh play.

**Scope cut.** Omit the extra deployment version discussed in `architect-1.md:13`. Checking both clocks for the known rooms covers P7 without changing the service.

VERDICT: CHANGES REQUIRED a520d5b92651ecbd3f8dcf74111e36f463a036a7657a378b6a4d0b23c181a428
