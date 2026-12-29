# SPEC review — Round 3

Digest verified. I reviewed the full revised specification, the Architect’s response and the unchanged domain baseline. Live GitHub access remains unavailable.

## Previous findings

| ID | Status | Reason |
|---|---|---|
| S6 | **Closed** | D1 introduces command ordering and explicitly rejects duplicate and superseded commands. The acceptance criteria cover reordered delivery. [Spec 93–97](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L93) |
| S7 | **Closed** | D11 includes retained paused playback, position reconciliation and restoration of the room’s current pause state and volume. This is compatible with the existing domain. [Spec 105–107](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L105), [play.ts 74–87](packages/core/src/domain/play.ts#L74) |
| S8 | **Closed** | The revised acceptance case checks unavailable search before connection and an ordinary search and add afterwards. Both are reachable through public actions. [Spec 68–71](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L68) |

## New finding

### S9 — Major — Command ordering can discard an unsuperseded playback request

**Evidence:** [Spec 93–97](docs/superpowers/specs/2026-12-29-use-cases-and-ports.md#L93), [design 210–221](docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md#L210), [room.ts 96–109](packages/core/src/domain/room.ts#L96).

**Trigger:** One owner skips A, causing the room to request B, then adjusts volume. The volume command reaches the player before the play command. One delivery inversion is sufficient.

D1 requires ignoring any command older than the newest received. A newer volume command does not supersede the instruction to play B. Under the stated rule, the player discards B, potentially continues playing A, and the room fails B after 60 seconds.

The S6 correction protects against resurrecting superseded playback, but its ordering rule is too broad for independent effects.

**Smallest fix:** Require duplicate and genuinely superseded commands to be ignored while preserving outstanding playback instructions across unrelated controls. A newer command may subsume an older one only when it carries the required effect. Leave the mechanism to the Builder.

Prove that delivering volume before the preceding play command still starts the intended play exactly once at the requested volume.

All eight previous findings are closed. One new major remains open. The four proposed defaults still require Product Owner approval.

VERDICT: CHANGES REQUIRED c5224a13881da828840ae964bce1b0c4f643707342f7eeb361b06b585155253c