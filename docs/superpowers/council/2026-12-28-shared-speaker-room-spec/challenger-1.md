## 1. Overall opinion

I would choose the same architecture. A Cloudflare application with one authoritative Durable Object per room and a Linux player responsible for playback and YouTube access fits the product, deployment constraints and intended audience. Separating room rules from Cloudflare and isolating `mpv` and `yt-dlp` are justified boundaries.

The principal omission is ownership of state that exists outside individual rooms. Pairing, idle players, room discovery and the global room cap need a coherent authority. The proposed architecture can accommodate this without another deployment.

I would also tighten the free-plan acceptance criteria and resolve several playback and permission ambiguities before accepting the spec.

**Evidence verified:** The supplied draft and the spec at local commit `be9627c` match the requested SHA-256 digest. I checked Cloudflare, Google and yt-dlp documentation. Live GitHub access was unavailable. I did not test real playback, YouTube mix availability or actual Cloudflare consumption.

## 2. Findings

### C1 — Major — Missing authority outside individual rooms

**Trigger:** Every owner pairs a player and starts a room. Every room eventually ends.

**Evidence:** Sections 6, 7.1–7.3 and 9 require persistent pairing, replacement and revocation, idle player connectivity, one room per owner, code-based discovery and a global limit of 20 rooms. The only defined state authority is an individual Room, which does not exist before creation and deletes its data when it ends.

**Smallest viable alternative:** Introduce one service-level registry within the existing Cloudflare application. Give it ownership of pairing, idle player routing, room admission, code resolution and capacity release. Keep all musical and membership rules inside Rooms.

Require observable outcomes for failed room creation, player replacement, room expiry and reopening after capacity becomes available.

A separate deployment or general-purpose user database is unnecessary.

### C2 — Major — The approved usage budget is incompletely enforced

**Trigger:** Every simulated 20-guest, five-hour party.

**Evidence:** Section 9 requires consumption below 5% of **every daily limit**. Section 10 counts requests and storage operations and checks sleep eligibility. It does not establish a quantitative duration threshold or distinguish the two request allowances.

The model also omits explicit assumptions for searches, automatic selections, player connectivity and service-level coordination.

Cloudflare confirms that hibernation eligibility avoids idle duration charges, that active duration remains billable, and that incoming WebSocket billing differs from raw analytics. [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

**Smallest viable alternative:** Make the following acceptance thresholds explicit.

| Daily resource | Maximum per reference party |
|---|---:|
| Worker requests | 5,000 |
| Durable Object billable requests | 5,000 |
| Durable Object duration | 650 GB-s |
| Rows read | 250,000 |
| Rows written | 5,000 |

Define a representative workload covering all enabled features and associated service-level activity. Require measured duration evidence where simulation cannot establish it. Include the permanent idle-player load separately in the overall capacity assessment.

Keep the existing staged measurement approach. The estimated 30 rooms per day remains a hypothesis until validated.

### C3 — Major — Unapproved exceptions to queue ordering and voting

**Trigger:** An owner reorders two guests’ songs, or a guest directly skips their own playing song after other guests have voted Keep.

**Evidence:** The request explicitly approves order added and the timed Skip/Keep procedure. Sections 7.4–7.5 introduce owner reordering and direct guest skipping. Section 7.7 permits direct skips to cancel votes.

These exceptions change ordinary product behaviour. Owner reordering is also presented without the **(call)** marker.

**Smallest viable alternative:** Preserve FIFO ordering and require guests to use the voting procedure. Retain owner intervention only as an explicitly documented exception.

If the Architect wishes to retain the additional permissions, the exact Product Owner question is:

> Should owners be allowed to override FIFO ordering, and should guests be allowed to withdraw their own playing song regardless of the room’s vote?

The tradeoff is greater individual control against predictable ordering and collective voting authority.

### C4 — Major — Playback handoff has no defined queue transition

**Trigger:** A guest with five waiting songs adds another while the player is preparing their first song. Alternatively, a person adds a song while an automatic selection is being prepared for playback.

**Evidence:** Sections 6, 7.5, 7.6 and 7.9 distinguish waiting and playing songs. The player confirms actual playback, while the Room controls ordering and limits. The interval between requesting playback and receiving confirmation is undefined.

This affects the approved five-song limit and whether automatic selections give way to human requests.

**Smallest viable alternative:** Define the observable transition.

- A person-added song continues to occupy its waiting slot until playback starts or the song is removed as failed.
- Preparing a song does not permit another selection to start concurrently.
- Define the precise commitment point after which an automatic selection is allowed to play despite a newly added human song.
- A failed or obsolete playback attempt cannot consume another queue entry.

Leave the acknowledgement and cancellation mechanisms to implementation planning.

### C5 — Major — Recovery after repeated playback failure is incomplete

**Trigger:** Three consecutive songs fail, followed by the owner correcting the player problem or adding a playable song.

**Evidence:** Section 7.9 stops playback after three failures and informs the owner. Neither the permissions table nor the owner screen defines how playback leaves that stopped condition. The behaviour of remaining queued songs is unspecified.

This can leave an otherwise healthy room indefinitely silent.

**Smallest viable alternative:** Preserve the remaining queue, expose an owner recovery action, and define when the failure count resets. A successful playback start should clear the consecutive failure count. Recovery should not require recreating the room.

### C6 — Minor — Short pairing codes lack an explicit guessing safeguard

**Trigger:** Someone attempts to claim a player during its ten-minute pairing window.

**Evidence:** Section 7.3 explicitly protects room codes against guessing. Section 7.2 specifies expiry and single use for pairing codes, but omits equivalent protection for the more consequential operation of binding a physical player to an account.

[RFC 8628 §5.1](https://www.rfc-editor.org/rfc/rfc8628.html#section-5.1) documents the relevant security consideration for short device authorization codes.

**Smallest viable alternative:** Require pairing codes to resist guessing through sufficient randomness and bounded attempts. Keep code length and precise rate limits as Builder choices.

## 3. Deferred to plan review

- **Alarm scheduling.** Cloudflare permits one outstanding alarm per Durable Object and provides at-least-once execution. Verify that vote deadlines, inactivity and disconnection expiry coexist and survive retries. [Cloudflare Alarms API](https://developers.cloudflare.com/durable-objects/api/alarms/)
- **Disconnected playback.** Verify reconciliation of commands, actual playback and stale reports across reconnects, including a song ending while disconnected.
- **Presence accounting.** Verify that multiple tabs and devices under one Google identity cannot inflate the vote denominator or bypass the opener cooldown. Google confirms `sub` is the stable account identifier. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
- **Player feasibility.** Retain the real Linux proof as the first build gate. yt-dlp documents search and mix support, and its official bundled executables include EJS. Actual operation on the intended hardware remains unverified. [yt-dlp README](https://github.com/yt-dlp/yt-dlp) · [EJS installation](https://github.com/yt-dlp/yt-dlp/wiki/EJS)
- **Usage accounting.** Verify actual storage operations, alarm writes, connection costs and billing conversions against the corrected acceptance criteria.

## 4. Residual candidates

| ID | Trigger and impact | Disposition |
|---|---|---|
| R1 | YouTube policy or extraction changes interrupt playback. | Closed — Product Owner |
| R2 | Shared free allowance exhaustion interrupts all rooms. | Closed — Product Owner |
| R3 | Someone possessing a room code joins remotely. | Closed — Product Owner |
| R4 | An offline player prevents search and automatic selection. | Closed — Product Owner |
| RC1 | Guests who have departed remain in the one-hour denominator, temporarily making skips harder. | Candidate — inherent in the approved voting rule |
| RC2 | A very long human-added video occupies the speaker until completion or intervention. | Candidate — designer’s unrestricted-duration choice |

I found no new evidence warranting reopening R1–R4.

**Verdict — UNRESOLVED.** C1–C5 remain open. C6 is non-blocking. The architecture is suitable once the missing ownership, acceptance and behavioural contracts are resolved.

Architecture Challenger: NOT ACCEPTED 181bc475d7687e4ea4cc1306525cd7182d07b27315f843b73189e0042a6a7120