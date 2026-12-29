# Architecture Challenger — SPEC review

**Five open findings — one blocker, three major, one minor.**

The artifact digest matches. The cached GitHub references match the requested baseline. Live GitHub verification was blocked, so I could not independently confirm issue #45. I reviewed the supplied specification against the local baseline and excluded the stale implementation plan and accepted residuals.

## S1 — Blocker — Revocation leaves an authorization gap

**Evidence:** [Spec lines 36–37, 48–52](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L36), [design line 107](docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md#L107).

**Trigger:** An owner replaces or unpairs a connected player. The Registry commits revocation before the room enters closing. During that interval, the old connection submits a report. A process interruption can extend the interval.

The room authenticates locally against its saved pairing and connection IDs. Both remain valid in that room until closing begins. This violates immediate revocation.

**Smallest fix:** Require the room to reject the old binding before the Registry completes revocation. Preserve recoverability across both operations. Prove that an old connection cannot act at any intermediate checkpoint after revocation takes effect.

## S2 — Major — Skipping can leave the speaker playing

**Evidence:** [Spec lines 93–95, 103–105](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L93), [room.ts lines 241–251](packages/core/src/domain/room.ts#L241), [design lines 214–220](docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md#L214).

**Trigger:** An owner skips the only playing song with auto queue disabled. The same situation occurs when a successful vote skips the last song.

The domain removes the current play. D1 produces no replacement command because nothing waits. The specification does not require a player command that stops the skipped play.

**Smallest fix:** Require every committed skip to stop the identified play, including when no successor starts. Cover direct and voted skips with an empty queue and verify that a delayed stop cannot affect a later play.

## S3 — Major — Playback starting during disconnection can falsely fail

**Evidence:** [Spec line 105](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L105), [playback.ts lines 72–88](packages/core/src/domain/playback.ts#L72), [play.ts lines 63–78](packages/core/src/domain/play.ts#L63), [design line 201](docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md#L201).

**Trigger:** The player receives a play request, loses connectivity before reporting startup, starts the song locally and reconnects while it is still playing. One disconnection is sufficient.

D11 requires accepting the continuing play's position. However, `playerReturned` renews an outstanding startup deadline. A position correction does not clear it. The room can consequently fail a song that is already sounding.

**Smallest fix:** Require reconciliation of confirmed startup on reconnect, including when the room still considers that play starting. Verify that the deadline clears, startup is recorded once and the song survives the renewed timeout interval.

## S4 — Major — Starting a room omits the idle-player handoff

**Evidence:** [Spec lines 67–68](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L67), [registry.ts lines 145–148](packages/core/src/domain/registry.ts#L145), [design lines 111–116](docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md#L111).

**Trigger:** An owner starts a room while the paired player is already connected and waiting at the Registry. This is the ordinary start path.

A5 covers startup and reconnection. B1 initializes and publishes the room. Neither requires directing the already-connected idle player into that room. `whereToGo` only answers a lookup.

**Smallest fix:** Add the successful handoff to B1. Require the waiting player to receive the room assignment after publication, establish the room connection and leave the Registry connection. Exercise this path without forcing a player restart or reconnect.

## S5 — Minor — Concurrent searches have ambiguous result ownership over time

**Evidence:** [Spec lines 24, 89–91, 97](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L24).

**Trigger:** One person submits search A followed by search B. B completes first, then A completes within its deadline.

“Newest result set” does not establish whether request order or completion order wins. The older search can invalidate the newer results the person is selecting.

**Smallest fix:** Define newest by request order. An older reply must not replace an already completed newer result set. Include that ordering in the existing concurrent-search acceptance check.

The four proposed defaults remain subject to Product Owner approval. None of these findings requires reopening an accepted residual or prescribing retry mechanics.

VERDICT: CHANGES REQUIRED 0347f1cbd770aa6e6ae30bc9d59b6a8fdf39c25c0385bd7268b95460ead8094e