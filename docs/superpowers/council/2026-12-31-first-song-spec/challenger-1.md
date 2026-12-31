Reviewed the specified artifact at `fa9296d`. The SHA-256 matches, and the local core matches `568066e`. Live GitHub verification was blocked by network restrictions and failed approval requests. The review uses the pinned checkout.

**Two major findings and four minor findings.**

### F1 — Major — Ending a room does not necessarily stop playback

**Evidence.** `2026-12-31-first-song-design.md:109–116,123`, `2026-12-28-shared-speaker-room-design.md:124`, `packages/core/src/usecases/route-player.ts:12–20`, `room-work.ts:212–216`.

**Trigger.** An owner ends a room during any playing song. The specification treats `room-ended` as an instruction to reconnect. The Registry subsequently routes the player to waiting, where no playback command tells it to stop. The same gap exists when an offline player returns after its room ended.

**Smallest fix.** Require immediate stop and disposal of the held play on `room-ended`. Require the same when reconnection establishes that the player no longer belongs to that room. Verify both outcomes with the browser stand-in.

### F2 — Major — Sign-out leaves existing connections authorised

**Evidence.** `2026-12-31-first-song-design.md:20,79,85–90,102–106`, `packages/core/src/usecases/run-room-event.ts:37–49`, `2026-12-28-shared-speaker-room-design.md:305`.

**Trigger.** An owner opens two tabs and signs out in one. The other connection retains its verified identity and can continue issuing owner commands. Cookie expiry presents the same problem for an open connection.

**Smallest fix.** Define sign-out across the current browser session, close its room connections, and reject messages after session expiry. Prevent outstanding actions from being replayed under a different signed-in identity. Include an observable two-tab sign-out check.

### F3 — Minor — Object ownership alone does not establish message order

**Evidence.** `2026-12-31-first-song-design.md:44,72,77,145`, `packages/core/src/usecases/run-room-event.ts:23–29,95–100`, `connect-member.ts:29–45`.

**Trigger.** A page connects while another event changes playback. The initial view is returned separately from broadcasts. An asynchronous delivery boundary can let the newer broadcast overtake that initial view. [Cloudflare documents interleaving during non-storage I/O](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/).

**Smallest fix.** Make line 77 an explicit serialization requirement covering initial views and broadcasts through their enqueueing on the same connection. Exclude waits for another object from that boundary. Keep views unnumbered if the existing ordering check proves this.

### F4 — Minor — The Registry has an unnecessary deletion operation

**Evidence.** `2026-12-31-first-song-design.md:67–72`, `2026-12-29-use-cases-and-ports.md:44–52`, `packages/core/src/usecases/close-room.ts:12–18,29–39`, `finish-closing.ts:9–15`.

**Trigger.** Every Registry-initiated close potentially crosses back into Registry for release. A separate remote removal operation exposes another route for deleting the record that remembers unfinished cleanup.

**Smallest fix.** Keep deletion private to Room after confirmed release. Let Registry request closure and retain responsibility for resolving unpublished reservations. Preserve the existing distinction between missing, unpublished and published rooms.

### F5 — Minor — Mixed SQL and alarm atomicity is asserted beyond the recorded evidence

**Evidence.** `2026-12-31-first-song-design.md:76,144–145`, `council/2026-12-31-first-song-spec/request.md:16`, `packages/core/src/ports/room-store.ts:61–64`, `registry-store.ts:17–20`.

**Trigger.** A storage failure during a change that also replaces an alarm could leave unfinished work without its wake-up if the assumed atomicity does not hold.

**Smallest fix.** Retain atomic persistence as the required outcome and make verification of mixed-write failure behaviour explicit for both objects. Cloudflare documents [write coalescing](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) and [alarm storage semantics](https://developers.cloudflare.com/durable-objects/api/alarms/), so there is no demonstrated platform incompatibility.

### F6 — Minor — The usage check leaves page-opening costs ambiguous

**Evidence.** `2026-12-31-first-song-design.md:102–104,153–157`, `2026-12-28-shared-speaker-room-design.md:260–279`, `packages/core/src/usecases/join-room.ts:55–68`, `connect-member.ts:29–45`.

**Trigger.** The specified party generates 1,200 guest page openings. Opening a shared chat link in a fresh tab loses the cached route and can add 2,400 Durable Object requests compared with same-tab reloads. Joining and connecting also independently change member state. [Cloudflare charges each `setAlarm()` as another row written](https://developers.cloudflare.com/durable-objects/platform/pricing/).

**Smallest fix.** Record fresh-tab and cached-tab costs separately and state which mix drives the projection. Include alarm writes and report Worker and Durable Object requests separately.

The named-step approach remains appropriate. I found no reason to introduce distributed transactions, mandatory view numbering or additional deployments. The accepted residuals remain closed.

VERDICT: CHANGES REQUIRED adc1ea70429af552fba68ec10210a32abf9e98a505d2fc252807b2bf86ed0b39