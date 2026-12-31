**Changes required.** Both SHA-256 digests match. The local core matches the pinned `origin/dev` commit `568066e`. Live GitHub verification was unavailable, and the escalation request failed. This review uses the pinned checkout. No files were changed.

I found three blockers, six majors and four minors. The accepted residuals remain closed.

Line references below use **Plan** for the reviewed implementation plan, **Spec** for the frozen first-song specification, and paths relative to `packages/core/` for core files.

## P1 — Blocker — The join contract contradicts an existing assertion

**Evidence.** Plan:85,116. `src/usecases/join-room.ts:18–28`. `test/usecases/join-room.test.ts:164–175`. `2026-12-29-use-cases-and-ports.md:77`.

**Trigger.** Every successful join. Task 1 removes the returned view, while the existing test requires it. The plan explicitly instructs the Builder to stop if an existing assertion cannot pass unchanged.

**Smallest fix.** Authorize moving that assertion to the subsequent `connectMember` result. Preserve the membership and activity assertions on joining. The frozen specification already puts the page connection after joining.

## P2 — Blocker — Two tests require opposite results from the same failed release

**Evidence.** Plan:106–116. `test/usecases/end-room.test.ts:166–172`. `test/usecases/world.ts:175–179`. `src/usecases/close-room.ts:12–18`.

**Trigger.** Every run of the proposed test. Both tests start a party, inject exactly one `registry.change` failure and call `closeRoom`. The existing test requires successful recovery before returning. The proposed test requires rejection and a retained closing record.

**Smallest fix.** Preserve the existing recovery guarantee. Make the new test fail every release attempt during that invocation, restore availability, then verify recovery by the saved wake-up.

## P3 — Blocker — The new dependency wiring bypasses existing fault tests

**Evidence.** Plan:46,82,93,116. `test/usecases/start-room.test.ts:68–98,220–276`. `test/usecases/replace-player.test.ts:72–88,199–245,277–340`. `test/usecases/world.ts:97–120`.

**Trigger.** Every run of the affected overlap tests. They inject delays and failures by replacing `rooms.change`, `rooms.remove` or `registry.change` in a copied dependency object. The proposed step ports close over the world's original dependencies. Those replacements consequently cease to intercept the crossings. Changing `stopAfter` cannot repair this.

The file map also understates the change. Forty-one use-case files currently declare `deps: Deps`, including `run-room-event.ts` and `change-registry.ts`.

**Smallest fix.** Authorize mechanical signature changes across the affected use cases and adaptation of the existing fault-injection arrangements to intercept the new steps. Preserve their scenarios and assertions. Add stopped-step coverage for `letIn` as well.

## P4 — Major — Closing can return while a late-created room still exists

**Evidence.** Plan:70–72,87–91. Spec:70–72. `src/usecases/close-room.ts:12–18,29–39`. `src/usecases/settle-start.ts:23–27`.

**Trigger.** An overlapping start creates the room after the first close reports it missing, but before the Registry releases its unpublished reservation. The new algorithm releases the reservation and returns immediately. At that instant a live room record exists.

The current implementation makes a final cleanup attempt even on that path. The proposed algorithm loses that guarantee without requiring a process failure.

**Smallest fix.** After resolving the unpublished or absent place, ask the Room to close once more before reporting completion. Retain the creator's existing obligation to close a room whose reservation disappeared. Add an interleaving test that checks the record **when close returns**, before allowing the creator to settle.

RC4 remains closed. This finding concerns a completed close with no interruption.

## P5 — Major — The mixed SQL and alarm failure test cannot establish atomicity

**Evidence.** Plan:155–169. Spec:78,149. `src/ports/room-store.ts:61–69`. `src/ports/registry-store.ts:17–22`.

**Trigger.** A save changes both the record and its next alarm. The prescribed trigger aborts the SQL insert before `setAlarm` is called. That test would pass even if a successful SQL transaction followed by a failed alarm operation left the record committed separately. The Registry case has the same gap.

Cloudflare documents synchronous transaction rollback and automatic batching of writes, with different constraints on each mechanism. [SQLite-backed Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

**Smallest fix.** Require a failure case for both objects in which SQL and the alarm mutation have both participated before failure. Verify the previous record, log where applicable, and alarm after reopening. Verify that no success or command escaped. Explicitly cover clearing a Registry alarm when `wakeAt` becomes null.

If the runtime cannot demonstrate the required guarantee, stop for an architecture decision. The frozen specification requires atomicity.

## P6 — Major — A lost player disconnect can fail the song before reconciliation

**Evidence.** Plan:236,242. Spec:82. `src/usecases/disconnect-player.ts:6–13`. `src/usecases/run-room-event.ts:80–86`. `src/domain/room-schedule.ts:26–28`. `src/domain/room.ts:96–109`. `test/domain/room-time.test.ts:60–67`.

**Trigger.** The speaker loses its connection while a song is starting. Its disconnect is lost, and the next event is the start-deadline alarm. Reconciliation calls `disconnectPlayer`, which first passes time through `runRoomEvent`. The room still considers the speaker online at that point, so it fails the play before recording the loss.

A song that actually started while disconnected can consequently be discarded on return.

**Smallest fix.** Define how missing-player reconciliation interacts with the start deadline. Add a test for a missing recorded connection discovered by that alarm, followed by reconnection holding the sounding play. Check the actual connection ID, so an unconfirmed replacement socket cannot conceal the missing player.

**Specification decision required** if recovery must change the existing tick-first contract in `2026-12-29-use-cases-and-ports.md:37`. The Builder should not decide which event wins.

## P7 — Major — A player routed to a room that ends before hello can remain stranded

**Evidence.** Plan:208–210,227–234,287–288. Spec:112–116. `src/usecases/connect-player.ts:20–38`. `src/usecases/run-room-event.ts:75–79`. `src/usecases/room-work.ts:212–216`.

**Trigger.** The owner ends a room while the player is connecting or reconnecting, after routing but before `hello` is accepted. The Room has already sent `in-room`, yet the new socket is absent from the saved current-player field. Cleanup therefore need not send it `room-ended`. A subsequent `connectPlayer` can return `room-ended` without emitting anything.

Task 6 specifies only the successful hello path. Automatic keep-alives can leave this rejected connection apparently healthy.

**Smallest fix.** Specify terminal handling for rejected hellos. A gone room must tell the player to forget the play and reconnect through the Registry. A rejected pairing must grant no access. Test ending between routing and hello.

## P8 — Major — The clients cannot observe the prescribed failed-upgrade statuses

**Evidence.** Plan:208,226,288,334. Spec:90,100. Node 24.19.0's bundled `internal/deps/undici/undici` at lines 14726–14732 and 14819–14825.

**Trigger.** Every incompatible player connection, and a remembered-room page connection attempted after its session has expired. The standard WebSocket API does not expose the failed upgrade's HTTP response as a status-bearing application event. A client cannot reliably distinguish the prescribed `426` or `401` from an ordinary connection failure.

The Node header capability recorded in the council request does not establish response-status visibility. [Node WebSocket documentation](https://nodejs.org/download/release/v24.0.0/docs/api/globals.html#class-websocket) and [WebSockets failure handling](https://websockets.spec.whatwg.org/).

**Smallest fix.** Define an observable version-refusal signal for the player. For pages, use the existing `/api/me` route to distinguish expired authentication from transport failure. Add tests against actual failed upgrades, including a transient failure that must still retry.

## P9 — Major — A cued or paused video can be reported as sounding

**Evidence.** Plan:265–274,285–287,316. `2026-12-28-shared-speaker-room-design.md:220–225`. `src/domain/playback.ts:72–80`. `src/usecases/connect-player.ts:8–13,41–47`.

**Trigger.** An ordinary unpaused play reaches `CUED` or `PAUSED` without reaching `PLAYING`. Task 9 reports `started`, cancelling the player's 45-second failure check. Core then clears the start deadline and resets consecutive failures. The room can show a playing song indefinitely while the speaker is silent.

YouTube distinguishes a video ready to play from a playing video. [IFrame Player API state definitions](https://developers.google.com/youtube/iframe_api_reference#onStateChange).

**Smallest fix.** For an unpaused request, require actual playback before acknowledging startup. Define the intentionally paused startup exception separately. Test an unpaused video that stays cued, an intentionally paused start, and a playback error after startup.

## P10 — Minor — The ordering and unloading assertions are weaker than their test names

**Evidence.** Plan:166,228–243. Spec:79,149. `src/usecases/connect-member.ts:29–45`. `src/usecases/run-room-event.ts:23–29,95–100`.

**Trigger.** A connecting page receives a newer broadcast, then an older initial view, then another correct broadcast. Comparing only its final view passes. Similarly, `isLive === true` after eviction does not establish that the saved room is unchanged.

**Smallest fix.** Check the observed sequence of identifiable committed states, including the initial view. Compare representative saved state and the alarm across eviction. For the lost-disconnect test, establish that the recorded connection is absent without normal disconnect handling having repaired it first.

Keep the existing prohibition on holding a concurrency block across a Registry callback.

## P11 — Minor — Player reconciliation and report retries lack end-to-end acceptance cases

**Evidence.** Plan:131–133,273–293. `src/usecases/connect-player.ts:8–47`. `src/usecases/report-position.ts:13–23`. `test/usecases/report-started.test.ts:193–235,249–271`.

**Trigger.** The player finishes or fails while disconnected, or loses an acknowledgement. The proposed connection test checks that hello holds a play, without distinguishing loading, sounding, paused, ended and failed states. Core depends on those distinctions, including `hadStarted` and the actual position.

**Smallest fix.** Require protocol and player tests for all held states, both values of `hadStarted`, replay of unacknowledged reports with their original IDs, and position numbering restarting on a new connection. Establish that reconciliation followed by replay advances only once.

## P12 — Minor — The Brave profile check tests the wrong process's access

**Evidence.** Plan:312–314,318–320. Spec:126. `docs/checks/2026-12-28-playback.md:41–45`.

**Trigger.** The owner sets `MUSIC_QUEUE_BROWSER=brave` on this machine, where that command resolves to `/snap/bin/brave`. A literal path comparison can select the hidden profile directory. Node can create a file there even when the confined browser cannot access it.

The recorded experiment already observed fallback to the owner's profile. [Snap home access](https://snapcraft.io/docs/home-interface/).

**Smallest fix.** Identify the selected executable before choosing the profile, cover the bare command and absolute snap path, and require evidence that Brave actually uses the isolated profile. Include shutdown in the hand check because ordinary signals failed in the previous experiment.

## P13 — Minor — The usage projection needs a defined event mix

**Evidence.** Plan:359–365. Spec:158–163. `2026-12-28-shared-speaker-room-design.md:270–277`.

**Trigger.** Every early usage run. Five human additions are specified, but the number of link lookups is unspecified. One reconnect multiplied by ten also produces ten reconnects against the reference party's five. The resulting five-hour projection depends on unstated assumptions.

**Smallest fix.** State the lookup count, distinguish measured reconnects from projected reconnects, and specify the common event used for the 20-versus-50-guest CPU comparison. Keep the first-opening and repeated-opening projections separate as already planned.

---

The named-step architecture remains viable. The immediate priority is resolving P1–P3 so that the Builder can execute Task 1 without weakening the existing evidence. P6 is the only finding above that may require revisiting an approved execution-order decision.

VERDICT: CHANGES REQUIRED 4f048c93fae32eedd6aedacf1eb039ca033e12abaff30d755a0fce238bdf499d