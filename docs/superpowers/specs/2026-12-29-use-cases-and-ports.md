# Use cases and ports

[Detailed implementation plan and Builder checklist](../plans/2026-12-29-use-cases-implementation.md)

**Scope approved 2026-12-29.** Track sprint approval, implementation and acceptance in [issue #45](https://github.com/hoanganh-ng/local-music-queue/issues/45). Sections 2 onward are the proposed sprint specification.

## 1. Approved scope

Build step 3 of the [room design](2026-12-28-shared-speaker-room-design.md#11-build-order) coordinates requests, player reports and deadlines through the existing domain. Cover room and player lifecycle, membership, search and song requests, queue and playback, voting, owner controls, auto queue, the activity log and recovery from failures.

Use in-memory substitutes for external systems. Demonstrate a complete party through application actions, including failures, reconnects and competing requests. Follow the [architecture](../../ARCHITECTURE.md#use-cases) and [testing rules](../../TESTING.md).

Leave Cloudflare, production storage, Google sign-in integration, network transport, real YouTube searches, Brave playback, pages, deployment and real infrastructure tests to later steps.

## 2. Authority and decisions

Use the [design](2026-12-28-shared-speaker-room-design.md) for behaviour. Section numbers below refer to that design. Follow the [glossary](../../GLOSSARY.md), [conventions](../../CONVENTIONS.md) and [domain plan](../plans/2026-12-28-playback-check-and-domain-core.md) Tasks 9 and 10 including its final review changes. The starting point is dev at a10d58f. Inspect the actual [domain](../../../packages/core/src/domain) signatures before writing tests.

**Proposed defaults requiring sprint approval**

- Allow each person, the owner included, 10 combined search and link requests per rolling minute per room, across tabs. The design requires a limit for guests; one rule for everyone is simpler and the owner's player does the same work either way. Reject excess requests before dispatch. A rejected request does not consume another slot. Keep this limit separate from code attempts.
- Give an automatic mix lookup the same 15-second response window as a search. Expiry follows the existing failed-pick behaviour. This bounds outstanding work without periodic retries.
- A pasted link resolves one song for confirmation. Only the explicit add action queues it. This gives search and paste the same protection against accidental additions.
- Keep at most 10 results per request, and only the result set of each person's newest answered request, for 10 minutes. Newest means asked last: a late answer to an older request is still shown to its asker but does not replace a newer set. Adding from an older set is refused with a request to search again. This keeps the room record small.

Once approved, the first task of the sprint adds these four rules to the design document, which stays the only source of behaviour.

**Terms used below.** A *pairing ID* is new each time a player is paired and is what gives a player authority over a room. A *connection ID* is new each time any page or player connects. They are never interchangeable: a reconnecting player has a new connection but the same pairing.

**Builder choices.** Choose signatures, identifiers, data structures, test fixtures and how to detect changes or serialize work. The IDs below identify observable responsibilities. Keep internal steps internal. Follow the existing one-action file convention for public use cases. Add a port only at first use.

## 3. Shared execution contract

Implement in packages/core/src/usecases with external boundaries in packages/core/src/ports. Put in-memory substitutes and tests under packages/core/test. Start with one real action and grow the shared path as needed.

1. Accept verified identity and connection context from the calling adapter. Reject invalid sources before they can change activity. Derive roles from room state. Treat a view-only connection as a separate kind of access. The room keeps the pairing ID it was opened for and the player's current connection ID, so it checks player authority without a Registry lookup on every room event.
2. Serialize changes per room and separately for the Registry. Load the latest snapshot and take one clock reading for this event. Run Room.tick first. If the room expires, finish cleanup and stop. Resolve due external request deadlines before accepting replies. A delayed alarm cannot extend a deadline.
3. For an authenticated member's human action, call noteActivity even when the action will be refused. A valid join or human return also counts. Check the specific permission before applying the action. A missing member cannot act. Passive reconnects, open sockets, background reads, alarms and player reports do not simulate human activity.
4. Apply the action, collect events in order and evaluate resulting work, including D1 and F2. Recheck current state after each transition. A refusal preserves any preceding deadline or activity changes. Use domain results for expected refusals. Return stable reasons for the pages to translate.
5. Commit changed room state once with its log additions and next wake-up intent. Keep log entries separate from the snapshot. Persist private pending work needed after unload. The snapshot, log additions and next wake-up succeed or fail together. An empty event list does not imply unchanged state. Avoid unchanged writes. Announce changes and issue commands only after successful persistence.
6. On failed save, discard uncommitted changes and send no success, public update or player command. A failed delivery after commit affects only that recipient: the others are still told, and the person who acted still gets the committed result. The recipient recovers from saved state on reconnect. Do not repeat the domain transition. Demonstrate duplicate delivery protection for non-idempotent actions, including an add that immediately started playing. Keep retries distinguishable from a deliberate second request: each deliberate member action carries its own command ID, and the room remembers a fixed number of recent accepted ones. A repeat changes nothing, does not count as activity, and returns the current view.
7. Everything kept in the room record beyond the domain snapshot has a stated maximum: pending requests, result sets, request times and remembered commands. Nothing in it grows with the number of connections made or events handled.

**Work across the Registry and a room.** An operation that would leak something if interrupted has one side that remembers it is unfinished and wakes itself to finish it.

| Operation | Remembered by | Order |
|---|---|---|
| Start | Registry, as a reserved room not yet usable | Reserve, create the room, make it usable. On failure release the reservation. On wake-up make it usable if the room exists, otherwise release it. If the reservation is gone when the room has been created, end that room. |
| Owner end, expiry | Room, as closing | Save closing with a wake-up, refuse all further actions, tell the player to stop, release the place and code by room ID, and only then delete the room's data and wake-up. |
| Unpair | Nobody needs to | Check the confirmation, end that player's room as above, if it has one, and only after the room has stopped accepting its player remove the pairing in one Registry save. That save checks again that the pairing is the confirmed one and that this player has no open room. If interrupted in between, the room has ended, the old pairing is still valid, and the owner asks again. |
| Start another of the owner's players | Registry, once it is a start | Check the confirmation and that the chosen player is there, end the confirmed room as above, then start as above. No pairing changes. If interrupted in between, the first room has ended and the owner starts again. |

Every step is safe to repeat and names the room by ID, so finishing old work cannot touch a newer room. Finishing never waits for someone to visit.

Model storage failure, time, IDs and randomness, the connections open in a room, targeted delivery and alarms using controllable substitutes. No waiting for a player reply inside a room operation. A reply is a new event. Never assume one transaction spans the Registry, a room and its connections.

## 4. Implementation sequence and acceptance tests

Write failing tests first for each slice. Use public actions against real domain objects. Each checkpoint below adds tests to the preceding ones. The Builder can split commits within a slice. Record test names against the IDs in the implementation PR.

### Slice 1. Pair a speaker and open a room

Design 7.1–7.3 and 9. Establish the shared execution path of section 3 first, with its log, delivery and wake-up, because ending a room already needs all of them. Then the Registry boundary and lifecycle, before accepting page actions.

- **A1** Issue a code for an unpaired player. Use domain code generation and limits. Retry collisions with fresh randomness, fail cleanly on exhaustion. Renew expired offers and invalidate the old code.
- **A2** Claim an active code once for a signed-in owner. On a wrong code record the failed attempt separately and save it. Use the same procedure for B2 with its own counter. Use a stable opaque attempt key supplied by the trusted boundary. Never store guest account IDs in the Registry.
- **A3, A4** Pairing another player adds it and replaces nothing. Require confirmation identifying the pairing ID and its open room, if it has one, before unpairing. Recheck on confirmation. End that room through B6, never the room of another of the owner's players, then revoke this pairing and return the former player to pairing, in the order given in section 3. From the moment the pairing is gone, nothing the former player sends is accepted anywhere. Replaying an old confirmation must spare a later pairing and a later room.
- **A5** Route startup or reconnect through Registry.whereToGo. An unpaired player gets setup, an idle one waits, and a bound one connects to its room. Only the player's current connection may report. A stale disconnect cannot evict its successor.
- **B1, H4** Return an existing room on repeated start of the same player. To start another of the owner's players, first end the open room, which the confirmation must name, and keep both pairings. For a new one check player availability and capacity, reserve a unique code and place, initialize the room and admit its owner. Publish a usable room only after initialization succeeds, then tell the waiting player to go to it; a player that misses this learns it from A5. The room opens with its speaker offline and plays nothing until the player has connected to it, so no song is commanded to a player that is not there yet. This first connection is not logged as a return. A player that never arrives is an ordinary offline speaker. If initialization fails, release the reservation by room ID and permit retry. Reconcile uncertain completion by ID before removing anything.
- **B6, H3** On owner end or expiry, follow the closing order in section 3: invalidate access, tell a connected player to stop and wait, release the code and place, then remove room data including pending work, log and alarms. Preserve pairing on ordinary end. An offline player receives no next song and drops the old room on return. Cleanup must be safe to repeat.

**Prove** that expired, reused and blocked codes fail, two owners competing for the last place produce one winner, and a repeated start by one owner returns one room. Start a room with a player already waiting and see it move there without a restart. Before it arrives search is refused and nothing plays; afterwards an ordinary search and add plays. Stop the process after each single step of start, switching players, end and unpair, and send reports from the former player at each of those points. Restore from saved state, fire only the saved wake-ups, and verify no leaked place, stale access or deletion of a newer room.

### Slice 2. Join, restore and observe a room

Design 7.1, 7.3, 7.8, 8 and 9. Every action here uses the shared execution path from Slice 1.

- **B2** Resolve the normalized QR or typed code for a verified person, check attempt limits and confirm the room is live. Give wrong and ended codes the same public outcome. Count a failed lookup once, including when expiry is discovered on entry. Admit by account identity and return the current view.
- **B3, B4, B5** Restore full state on return. Multiple tabs share one member. Only the last disconnect records departure. Distinguish a deliberate page return from automatic reconnection: both mark the person as here again, so they keep counting for votes, but only the deliberate return is human activity. Record first arrival once.
- **G1, G2** Return the member view with permitted actions, current play, queue, settings, speaker status and vote totals. Supply a separate read-only big screen view with the join code, current song, upcoming songs, vote deadline, pause and speaker status. Never serialize raw snapshots, private ballots, search results, account IDs or credentials into public views. People appear by display name, and each person's own songs are marked as theirs.
- **G3, G4** Store domain activity in order, retain the newest 500 and return the latest 50 on opening with older entries on demand. Include totals without voter choices, and display names instead of account IDs. Deliver committed public changes to this room only. Avoid log reads for ordinary actions.
- **H1, H2** (built in Slice 1, exercised here) Run the shared deadline path on messages and alarms. Schedule the earliest of Room.nextWakeAt and outstanding request deadlines. Recompute after changes. A redundant alarm is harmless.

**Prove** that two tabs produce one join, an outsider cannot prolong a room, a read-only client cannot mutate it, and an expired room cannot be revived by a simultaneous join. Check pagination across the retention boundary, room isolation, no notifications on save failure, and that one dead connection does not stop the others being told. Verify a guest who reconnects automatically still counts for votes over an hour later, and that no view or log page contains an account ID.

### Slice 3. Find, add and control songs

Design 7.4, 7.5, 7.9, 7.10 and 9. Complete the first path from a guest request to a player command.

- **C1, C2** Check membership, permission, online player and the proposed guest limit. Accept text or a validated video ID extracted by the input adapter. Specify boundary fixtures for YouTube, YouTube Music, a video with playlist parameters, invalid hosts and playlist-only links. Leave URL parsing to the adapter. Persist request identity, the person that asked, pairing ID and deadline before dispatch.
- **C3, C4** Match the reply to the pending request. A reply after the player reconnects still counts; one from another pairing does not. Send results or failure only to its requester, on every page they have open. If they have none, keep the results for that person and send nothing. Close on completion, failure or timeout. Ignore duplicates, mismatches and late replies. Keep pending requests recoverable across unload without holding the room awake.
- **C5** Resolve a selection against trusted results for that requester. Reject fabricated metadata and live streams. Use toSong and Room.addSong with a fresh entry ID. Recheck limits and duplicates at add time. Return the refusal reason or the committed change.
- **C6, C7** Check mayRemove against the actual waiting entry. Reserve moves for the owner. Target stable entry IDs so stale actions cannot affect another song.
- **D1** When eligible, call startNext with a fresh play ID. Commit the transition and send the corresponding command once. A person immediately regains the waiting slot. There is one kind of playback command. It carries the complete wanted state: the play and its song with the position to start from, or no play, plus pause and volume, and a number that rises with every command in the room. The player follows the highest number it has seen and ignores the rest, so the newest command that arrives replaces all earlier ones, and a repeated or late one can neither bring back a skipped song nor lose a newer one. A command that never arrives is recovered on reconnect or by the start deadline. It leaves a play it already holds running, and never restarts one it has finished. Send the command whenever the wanted state changes, including to no play when a song is skipped or times out with nothing waiting. No preloading.
- **D2–D5** Accept started, position, ended and failed reports only for the active player and play. Apply position corrections on reports without periodic writes. Use the domain to determine failure pauses, log events and advancement. Keep a failure reason safe for public display.
- **D6–D9** Check owner authority for direct skip, pause, resume and volume. Bind play-specific commands to the observed play, including a pause delayed until a different song. Support room resume after repeated failures with no current play. Preserve the start deadline during a loading pause. The future player must still acknowledge startup within that deadline.

**Prove** private concurrent searches survive reload, a reply at 15 seconds loses to expiry, and blocked or offline searches dispatch nothing. Test a selection from a replaced result set, a forged selection, a sixth waiting song, concurrent duplicate adds, another guest's removal, replayed add after advancement, a double skip, late reports, player commands delivered twice and in the wrong order (a volume change overtaking the skip before it still starts the right song once), a direct skip and a start timeout with nothing waiting (the speaker is told to stop that play), a loading pause and recovery from three failures. Verify the next song starts only once.

### Slice 4. Vote and recover playback

Design 7.7–7.10. Exercise time and connection changes against the same execution path.

- **E1, E2** Only guests may open or change a vote. Supply the observed play ID and verified person. Delegate eligibility, cooldown, guest counts and arithmetic to the domain. Publish the deadline and totals.
- **E3** Apply early or timed settlement once. Let the domain cancel on end, failure or direct skip. Never carry a ballot onto the next play.
- **D10, D11** On loss remember the position and mark the speaker offline. On return the player says which play it holds and whether that play is loading, sounding at a position, paused at a position, ended or failed, or that it holds none. If the play started while away, record the start first, once. Reconcile an ending or failure before reporting the player back. For the same continuing play accept its real position; if it is already sounding or paused after starting it needs no further start confirmation, and if still loading it gets a renewed start deadline. For a restart request the saved play at its remembered position with a renewed start deadline. Then send the player the wanted state, since the owner may have paused, resumed or changed the volume meanwhile. Preserve pause state and avoid a second start log. Ignore reports from superseded connections.

**Prove** a late alarm cannot let an overdue vote change, two devices still cast one person's vote, an owner cannot vote, and a late ballot cannot skip the next song. Cover a paused song kept through a disconnection, a pause and a resume made while the player was away, a voted skip with nothing waiting, a song that started while the player was away and outlives the old start deadline, a track ending or failing offline, restart while paused, renewed startup timeout, reconnection just before expiry and return at expiry. Repeat after restoring all state.

### Slice 5. Keep music going

Design 7.6 and 7.9. Use Room.wantsAutoPick, askAutoPick and offerAutoPick without duplicating selection rules.

- **F1, F2** Permit only the owner to toggle. After advancing playback, request one mix if eligible. Persist its ID, pairing ID and deadline before dispatch. Do not poll.
- **F3, F4** Match a timely response to the outstanding pick and let the domain decide suitability. A person adding a song invalidates the outstanding pick. If accepted while idle, run D1 immediately. Empty, failed or expired lookups leave the room quiet when the current song ends. Discard late answers and avoid retries until a person adds a song.
- **F5** Apply inactivity through tick and wake through noteActivity. Preserve the existing handling of a still-pending response after off then on. Waking alone must not resurrect an expired request.

**Prove** no pick before a seed, no parallel mix requests, human priority both before and after the auto song starts, and no interruption of a playing song. Test off/on during lookup, idle rest and wake, unsuitable results, late replies and recovery after a human addition.

### Slice 6. Demonstrate the whole party

Run a deterministic scenario through public use cases only. Restore saved state between events and advance a fake clock. Pair, start, join with multiple guests, search, add, start playback, vote, disconnect, reconnect, play an auto pick and end the room. Verify the public view, private replies, command order, log and final cleanup. Replay selected messages and inject a failed save. Assert no cross-room disclosure, duplicate advancement or activity from background traffic.

## 5. Review and handoff

**Entry gate.** The Product Owner approves this sprint and its proposed defaults in the tracking issue before Builder work starts. The approved plan must be available on the implementation base. Branch from current dev and check for intervening changes.

**Blockers.** Stop the affected slice and record a reproducing test or sequence in the issue if an approved flow requires changing a domain rule, a port depends on impossible cross-room atomicity, or identity, revocation or recovery cannot be enforced. Seek an architecture decision before changing the baseline. Real accounts, hardware and deployment are unnecessary for this sprint.

**Required evidence in the unmerged Builder PR**

- Map each inventory ID to its implementation and named tests. Identify internal operations and the remaining adapter obligations.
- Include the full pnpm check result and comparison to the 187-test baseline. Show targeted failures before fixes for any newly discovered bugs.
- Include the whole-party trace and fault tests for competing starts, partial cleanup, expired requests, stale playback messages and save-before-send ordering. Show read and write counts for a small event and a log request.
- Identify any changed domain files, deviations, remaining risks and reasons for new dependencies. Do not claim live Cloudflare costs, browser playback or real connection behaviour from stand-ins.

**Acceptance.** All slice checks and the full suite pass. The Architect reviews the actual diff and evidence against this plan. The Builder leaves its PR open and unmerged. Record review findings and the Product Owner's merge decision in the tracking issue.
