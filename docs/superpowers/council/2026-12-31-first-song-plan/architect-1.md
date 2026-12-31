# Architect response, plan round 1

- **P1 ACCEPT.** The view assertion moves to the following `connectMember`. It is the only one that may move.
- **P2 ACCEPT.** The new test takes the Registry down for the whole call. The existing recovery test stays.
- **P3 ACCEPT.** `World.with(changes)` builds dependencies whose step ports use the replaced parts. The type change to all use cases is listed. `letIn` is stopped at every point.
- **P4 ACCEPT.** `closeRoom` always asks the room a second time after resolving the place. Tested at the moment it answers.
- **P5 ACCEPT, with evidence.** Rows and alarm are now written inside one `transactionSync`. Tried with @cloudflare/vitest-plugin 1.13.2: throwing after an SQL update and `setAlarm`, and after an SQL update and `deleteAlarm`, left the old row and the old alarm, also after unloading. The test now fails after both.
- **P6 DEFEND, as minor.** An ordinary disconnect during a start is recorded at once and works, as existing tests show. The finding needs a second, independent fault: the object must be stopped before it handles that disconnect, and stay without any event until the start deadline, within one minute. The effect is one song counted as failed. By the severity bar that is minor. Recorded as RP1; the accepted tick-first order stays. The connection ID part is ACCEPTED: only the recorded connection counts.
- **P7 ACCEPT.** Refused hellos have defined endings, and a removed room sends every remaining socket away.
- **P8 ACCEPT.** An outdated player gets a close code after a completed upgrade. Pages ask `/api/me` when a connection fails before opening.
- **P9 ACCEPT.** `started` needs real playing unless the room wants the song paused.
- **P10 ACCEPT.** Views are compared as a sequence, state and alarm across unloading, and the lost connection is shown to be recorded first.
- **P11 ACCEPT.** All five held states, both values of `hadStarted`, original report numbers, and moving on once.
- **P12 ACCEPT, with evidence.** The browser is resolved before the profile is chosen, and must be seen to use it. Tried with the snap package: closing the debugging pipe ends the browser within a second, where signals were refused before.
- **P13 ACCEPT.** One lookup per add, five reconnects in the projection, and adding a song as the compared event.
