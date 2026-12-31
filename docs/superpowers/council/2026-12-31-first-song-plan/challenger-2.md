**Changes required.** All three SHA-256 digests match. The local core matches the pinned `origin/dev` commit `568066e`. Live GitHub verification was unavailable, and the escalation request failed. This review uses the pinned checkout. No files were changed.

Twelve previous findings are closed. One remains minor. I found one new major and one new minor.

Line references use **Plan** for the revised implementation plan, **Spec** for the frozen first-song specification, and paths relative to `packages/core/` for core files.

## Round 1 findings

| ID | Decision | Reason |
|---|---|---|
| P1 | **CLOSED** | Plan:85,96,120 explicitly authorizes moving the view assertion to `connectMember` while preserving the join assertions. |
| P2 | **CLOSED** | Plan:109–117 now makes the Registry unavailable throughout the invocation. The existing single-failure recovery test remains valid. |
| P3 | **CLOSED** | Plan:46,82,94–95,122 covers the dependency signature changes, rewiring through `World.with`, existing fault arrangements and stopped `letIn` calls. |
| P4 | **CLOSED** | Plan:89–92,122 requires the second close regardless of the place's state and checks the record before the creator resumes. |
| P5 | **CLOSED** | Plan:162,174 places both mutations inside `transactionSync` and requires failure after both, including alarm deletion, with verification after unloading. The Architect reports successful local experiments in `architect-1.md:7`. |
| P6 | **CLOSED** | Plan:244,388 checks the recorded connection ID and explicitly accepts the remaining deadline race as RP1. The existing tick-first contract stands. I accept the revised severity under the council's rule. |
| P7 | **CLOSED** | Plan:238,242,251–252 defines both rejected hello outcomes and removes remaining sockets, including those awaiting hello. |
| P8 | **CLOSED** | Plan:142,214,224,298,303,348,356 provides observable version refusal and an authentication check after a failed page upgrade. Transient failures remain retryable. |
| P9 | **CLOSED** | Plan:295,328,332 requires actual playback for an unpaused start, distinguishes intentional pause and covers errors after startup. |
| P10 | **CLOSED** | Plan:172,250,253 compares saved state and alarm across unloading, establishes the lost-disconnect precondition and checks the sequence including the initial view. |
| P11 | **RETAINED — Minor** | Plan:147,296–303 covers the held states and single advancement, but the named player tests still omit two observable retry guarantees. Detailed below. |
| P12 | **CLOSED** | Plan:322–325,330–333 resolves executable selection, requires browser-written profile evidence and includes shutdown verification. |
| P13 | **CLOSED** | Plan:374–378 fixes the lookup count, projected reconnect count and common event for the CPU comparison. |

### P11 — Retained minor — Report identity and position numbering remain untested at the player boundary

**Evidence.** Plan:147,296–303. `src/usecases/connect-player.ts:23–37`, `src/usecases/report-position.ts:13–23`, `test/usecases/report-started.test.ts:166–175`.

**Trigger.** A player reconnects with an unacknowledged report or after sending numbered position corrections.

The revised rules require the original report numbers and a fresh position sequence. The named tests can still pass if the player assigns fresh report numbers on replay or continues the previous connection's position sequence. Core independently suppresses repeated endings, so observing one advancement does not establish either property.

**Smallest fix.** Extend the existing stand-in server test to compare report numbers before and after reconnecting and assert that the first position correction on the new connection is numbered `1`.

## New findings

### P14 — Major — Ending a room closes the requesting socket before its required answer

**Evidence.** Plan:234–236,242,257,350. Spec:70,79,109. `src/usecases/end-room.ts:10–15`, `src/usecases/run-room-event.ts:23–29`, `src/usecases/room-work.ts:116–118,212–216`.

**Trigger.** Every successful owner End room action.

The prescribed sequence is:

1. `endRoom` marks the record as closing.
2. Core saves it and sends `room-ended` to every page, including the requesting owner's.
3. Task 6 closes each recipient's socket immediately.
4. Core attempts cleanup and returns the action outcome.
5. Task 6 requires an `answer` for that action.

The requesting socket has already sent its Close frame. Cloudflare documents that a subsequent `send()` throws `TypeError`. [WebSocket state and error behaviour](https://developers.cloudflare.com/workers/runtime-apis/websockets/#state-and-error-behavior).

The existing test also deliberately allows the owner's action to succeed while cleanup remains unfinished (`test/usecases/end-room.test.ts:50–60`). The terminal notification must preserve that distinction.

**Smallest fix.** Define `room-ended` as the terminal response that clears outstanding page actions, including the accepted End room command. Require `answer` only while the connection remains nonterminal. Add a real-socket assertion that the requesting owner receives the terminal notification, closes cleanly and never retries the command.

Keep Registry confirmation of completed cleanup separate. No frozen specification change is required.

### P15 — Minor — The two-copy test does not cover contention for the browser profile

**Evidence.** Plan:29,298,303,322–325,330–333. Shared-speaker design:297.

**Trigger.** An owner starts a second copy of the player on the same Linux account while the first is running.

Both copies select the same browser profile. Chromium documents that two running browser instances cannot share a user data directory. Its Linux startup mechanism can forward the second launch to the existing process and terminate the second process. [Chromium user data directory](https://chromium.googlesource.com/chromium/src/%2B/HEAD/docs/user_data_dir.md), [Linux process singleton](https://chromium.googlesource.com/chromium/src/%2B/refs/heads/main/chrome/browser/process_singleton_posix.cc).

The connection-only test can demonstrate replacement while the real second player exits during browser startup. The revised debugging-pipe shutdown mechanism makes a clean handover feasible.

**Smallest fix.** Require the same-machine handover to leave exactly one functioning player with its isolated browser. Include a stand-in that refuses a second simultaneous launch against the same profile, or extend the existing manual Brave check. Leave the startup sequencing to the Builder.

## Review judgment

P14 is the only finding that prevents acceptance. It concerns an ordinary owner action and conflicting fixed instructions. The correction is confined to terminal message handling and its acceptance test.

P11 and P15 remain minor. The named-step architecture, frozen specification and accepted residuals can stand.

VERDICT: CHANGES REQUIRED d64746e5328715edae5f477c058a0aa25e0278f551c791a0a070d8d8dbb9dead