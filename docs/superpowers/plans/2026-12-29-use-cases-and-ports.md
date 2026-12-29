# Use cases and ports

**Scope approved 2026-12-29.** The implementation plan is still in review. Builder work has not been authorized.

## 1. Approved scope

Build step 3 of the [room design](../specs/2026-12-28-shared-speaker-room-design.md#11-build-order) coordinates requests, player reports and deadlines through the existing domain. Cover room and player lifecycle, membership, search and song requests, queue and playback, voting, owner controls, auto queue, the activity log and recovery from failures.

Use in-memory substitutes for external systems. Demonstrate a complete party through application actions, including failures, reconnects and competing requests. Follow the [architecture](../../ARCHITECTURE.md#use-cases) and [testing rules](../../TESTING.md).

Leave Cloudflare, production storage, Google sign-in integration, network transport, real YouTube searches, Brave playback, pages, deployment and real infrastructure tests to later steps.
