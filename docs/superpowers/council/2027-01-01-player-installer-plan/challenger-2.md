# Architecture Challenger · Plan round 2

I compared [round 1](plan-r1.md) with the [corrected round 2](plan-r2.md). The live plan matches the corrected snapshot and dispatch digest. The [frozen specification](spec.md) is unchanged. GitHub dev remains e81209b and the reviewed code and tests match that baseline. References below are round-2 plan lines. This verdict covers the plan. The laptop and release checks remain for implementation.

## Round 1 findings

| ID | Judgment | Reason |
|---|---|---|
| P1 | CLOSED | Lines 232, 245, 266 and 281–288 separate owner commands from unit dispatch. Both internal commands run while the switch is activating. |
| P2 | CLOSED | Lines 155–161 and 342 move direct startup into development.ts and test the extracted program for unwanted startup and graceful shutdown. |
| P3 | CLOSED | Lines 206–210, 220, 240 and 317–321 keep both units and the launcher stable, run recovery from the old version and treat a rejected restart as a failed trial. |
| P4 | CLOSED | Lines 207–211 and 216–219 record the decision before cleanup. Replay finishes it even if readiness changes. Tests check both links and retained folders, including back. |
| P5 | CLOSED | Lines 28 and 83–88 account for the snap's space-separated command line, reject a bare path and the development suffix, and check actual release of the profile even after exit 1. The laptop observation justifies dropping my NUL-only proposal. |
| P6 | CLOSED | Lines 57, 67, 88 and 155–161 move tests to browser-first startup, migrate the page assertions, cover stop codes and seed the development binary. The duplicate reload is gone. |
| P7 | CLOSED | Lines 104 and 221 exercise fresh objects on shared storage and a live but unready page through rollback. Zero candidate sockets rules out candidate playback reports. The old player must resume the same play and position. Lines 363–367 retain the real-room check. |
| P8 | CLOSED | Lines 118–122 separate the renewal limit from the single retry and cover the old binary for both search and mix. |
| P9 | CLOSED | Lines 232, 240–245, 264–266 and 281 use the selected archive, skip same or older versions, respect owner stop and reject root before locking. |
| P10 | CLOSED | Lines 274, 331–332 and 361–367 include the lockfile, pin the checked-out installer to the uploaded candidate, isolate local trials and require a fresh version after changes. Promotion reuses the tag. |
| P11 | CLOSED | Lines 285–286, 334 and 338–341 share a runtime lock, exercise piped input and contention, and isolate the absolute snap path. |
| P12 | CLOSED | Lines 207, 222 and 265 allow five minutes for the switch and separately fail the version copy, including cleanup. |
| P13 | CLOSED | Lines 239 and 264 detect the legacy entry before it acquires a profile and cover both profile locations. The test includes the waiting case. |

## New findings

**P14 · Minor · The repeated-crash assertion assumes the player is running at the deadline.** Plan 17, 101 and 104, spec 98. Whenever the last crash occurs at second 44 and the next request arrives at second 55, the player cannot report at second 45. The rule already handles this correctly. Replace “fails within 45 seconds” with “fails without another sound attempt on the first request at or after 45 seconds” and advance the test clock past the deadline between instances. No new timer or specification change is needed.

**P15 · Minor · Isolate the legacy-process check in the pasted-line test.** Plan 19–22, 239, 336–338 and 361. The owner's legacy process is deliberately running during checks. If the extracted installer reads the real process list, each fresh-home success test on that laptop will see the existing player even with a temporary HOME and PATH. Use the existing stand-in approach for process discovery in the script fixture, with a positive legacy-process fixture for the refusal case. Keep the production check intact.

No open blocker or major remains. Keep the cuts to same-version repair, repeated unit installation and the second reload timer.

VERDICT: ACCEPTED 5b506026175210c281492293e48a2db76c3bcbbb5db1acff68cc741c14c1c4f9
