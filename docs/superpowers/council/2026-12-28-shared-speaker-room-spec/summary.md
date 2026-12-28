# Council record: shared-speaker room, spec stage

- **Status:** ACCEPTED by both roles, awaiting Product Owner approval
- **Accepted digest:** `0bd712947f07e72a4408593a16aeba0be267011d53276e759d16910d02aa3d95` (`spec-r1.md`)
- **Original digest:** `181bc475d7687e4ea4cc1306525cd7182d07b27315f843b73189e0042a6a7120` (`original.md`)
- System Architect: ACCEPTED 0bd712947f07e72a4408593a16aeba0be267011d53276e759d16910d02aa3d95
- Architecture Challenger: ACCEPTED 0bd712947f07e72a4408593a16aeba0be267011d53276e759d16910d02aa3d95

| Role | Runtime | Model |
|---|---|---|
| Challenger | Codex CLI 0.179.0, read-only, high effort | requested and CLI-reported `gpt-6.3-astra` |
| Architect | Claude Code subagent, fresh context | inherited from host; not separately reported |

The host coordinated. After round 1 it corrected `request.md`, which had omitted the Product Owner's approval of owner reordering.

| Finding | Severity | Architect | Result |
|---|---|---|---|
| C1 No owner for state outside rooms | Major | Accept | Closed |
| C2 Usage budget incompletely enforced | Major | Refine | Closed |
| C3 Exceptions to order and voting | Major | Refine | Closed |
| C4 Waiting-to-playing undefined | Major | Refine | Closed |
| C5 No recovery after repeated failures | Major | Accept | Closed |
| C6 Pairing code guessing | Minor | Accept | Closed |
| C7 Ending a room while the player is offline | Minor | Accept | Open, non-blocking; wording proposed in `architect-2.md` |

Residuals: R1 to R4 (Product Owner), RC1 to RC3 (Architect). See section 14 of the spec.

Order: `original.md`, `request.md`, `challenger-1.md`, `architect-1.md`, `spec-r1.md`, `challenger-2.md`, `architect-2.md`.

**Afterwards:** the Product Owner approved the design. The C7 wording and a new build order were then written into the live design, so it no longer matches the accepted digest.
