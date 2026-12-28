# Architecture Challenger — Round 1

## 1. Overall opinion

**NOT ACCEPTED.** The direction is sound, but three major findings need resolution before these rules become the project's permanent instructions.

I support the class/type/function split. Classes protect state transitions, read-only types represent values, and functions express stateless decisions. This fits the Product Owner's preference for selective OOP. I would make the examples illustrative and let actual behaviour justify each class. Identity alone is insufficient justification.

The principal weakness is that the rules promise stronger automated enforcement than the named tools establish, while weakening some acceptance obligations already present in the design.

Keep the inward dependency boundaries, domain-first testing, explicit refusals, deterministic domain logic and two-deliverable constraint. Relax prescriptions that dictate implementation shape without protecting a requirement.

**Evidence:** I verified the supplied rules digest and the baseline design's Council-accepted digest, `0bd712947f07e72a4408593a16aeba0be267011d53276e759d16910d02aa3d95`. GitHub inspection was unavailable because the network request failed and escalation was rejected. This review relies on the supplied local artifacts and public documentation.

## 2. Findings

### C1 — Major — Named exports conflict with Cloudflare Workers

**Trigger:** The Builder creates the cloud application's HTTP entry point. This occurs in every ordinary implementation of the chosen architecture.

**Evidence:** Rules §5, line 94, requires named exports exclusively and marks this automatic. Design §5 requires Workers with Durable Objects.

Cloudflare requires ES modules for Durable Objects and requires the module Worker's handler object to be the default export. Biome can enforce the prohibition, which makes the contradiction actionable.

[Cloudflare module Workers](https://developers.cloudflare.com/workers/reference/migrate-to-module-workers/) · [Biome noDefaultExport](https://biomejs.dev/linter/rules/no-default-export/)

**Smallest viable alternative:** Require named exports except where an external runtime or framework requires a default export. Scope the automated exception to those entry points.

### C2 — Major — The automated enforcement contract overclaims its coverage

**Trigger:** A Builder introduces an untyped value through ordinary JSON parsing, or accesses a network API without importing a dependency. Either can occur during routine development.

**Evidence:** Lines 5, 19 and 92 promise automatic enforcement of unrestricted prohibitions.

TypeScript's own declaration of `JSON.parse` returns `any`. Strict mode and Biome's explicit-`any` prohibition do not together eliminate that source of untyped values. Similarly, dependency-cruiser checks dependencies between modules. A global `fetch()` call creates no import edge.

[TypeScript noImplicitAny](https://www.typescriptlang.org/tsconfig/noImplicitAny.html) · [TypeScript JSON declaration](https://raw.githubusercontent.com/microsoft/TypeScript/v5.9.3/src/lib/es5.d.ts) · [Biome noExplicitAny](https://biomejs.dev/linter/rules/no-explicit-any/)

The following is my assessment of the complete automation claim.

| Rule | Verification |
|---|---|
| Inward dependencies and no cross-app imports | Supported through [dependency-cruiser rules](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md). |
| Web imports only core types | Supported with `type-only` dependency checks and TypeScript pre-compilation dependency collection enabled. |
| No external runtime imports in core | Supported through dependency restrictions. Runtime globals require additional checks. |
| Strict TypeScript, no explicit `any`, no `@ts-ignore` | Supported through TypeScript and [Biome](https://biomejs.dev/linter/rules/no-ts-ignore/). This does not prove the absence of propagated `any`. |
| No `!` | [Biome](https://biomejs.dev/linter/rules/no-non-null-assertion/) covers postfix non-null assertions. The rule should distinguish these from ordinary logical negation. |
| Naming and filenames | [Identifier](https://biomejs.dev/linter/rules/use-naming-convention/) and [filename](https://biomejs.dev/linter/rules/use-filenaming-convention/) conventions are configurable. I could not verify the exact combined configuration proposed here. |
| Named exports | Supported, subject to C1. |
| Formatting | Supported by [Biome's CI checks](https://biomejs.dev/reference/cli/). |

**Smallest viable alternative:** Mark precise, mechanically detectable restrictions as `[auto]`. Keep the broader architectural invariants as review obligations. Require strict TypeScript, prohibit explicit `any` and non-null assertions, and require external values to enter as `unknown` or through validated boundaries. Restrict forbidden core globals using [Biome's restricted globals rule](https://biomejs.dev/linter/rules/no-restricted-globals/) where applicable.

No new linting subsystem is justified.

### C3 — Major — The testing and completion rules omit mandatory design evidence

**Trigger:** The Builder completes Room, Registry or player work and judges it against rules §§6 and 11. This affects normal delivery of each component.

**Evidence:** Lines 103–117 and 146–149 reduce completion to the listed tests and a clean `pnpm check`. Design §§9–10 establish additional obligations.

| Design obligation | Gap in the rules |
|---|---|
| Room tests against the local Cloudflare runtime | In-memory use-case tests and light adapter tests do not establish unloading and reconnection behaviour. |
| Registry capacity, cleanup and revocation | No explicit reference to these required acceptance cases. |
| Automated usage simulation | The rules do not distinguish the four measurable simulation limits from running time. |
| Real-account measurements | Missing for both the simulated party and idle players. |
| Player verification | Missing the stand-in tests and manual speaker check before release. |

Cloudflare provides a [Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/) for runtime-level testing. Its [pricing documentation](https://developers.cloudflare.com/durable-objects/platform/pricing/) confirms that hibernation eligibility affects billed duration.

A passing local simulation cannot establish the complete free-plan obligation.

**Smallest viable alternative:** Add one authoritative cross-reference to the testing and completion rules.

> The applicable checks in design §10 are required at their stated milestones. `pnpm check` covers automated checks. Real-account measurements and the player release check require separate evidence.

This preserves concentrated domain testing without duplicating the design or requiring live measurements on every pull request.

### C4 — Minor — Snapshot requirements encourage unnecessarily broad persistence

**Trigger:** A Builder restores a Room or Registry after hibernation to process a small event. This is routine operation.

**Evidence:** Line 46 mandates snapshots for every stored class. Line 121 prohibits rereading a whole room for small events. Design §9 also limits activity-log retrieval.

Cloudflare confirms that [hibernation discards in-memory state](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/). Snapshots are therefore reasonable for independently stored domain state. The platform does not require a complete object graph to be reconstructed.

The design's simulated party includes 1,200 page openings. Reading 50 log entries on each consumes up to 60,000 of the 250,000-row allowance before other reads. Reading 500 separate log rows each time would consume up to 600,000.

Those figures illustrate the risk of loading unrelated data. They do not establish the cost of a particular snapshot representation.

**Smallest viable alternative:** Require recoverable authoritative state and storage-independent domain objects. Permit snapshots for independently persisted state. Explicitly allow derived and disposable state to remain in memory.

**Deferred to plan review:** Snapshot granularity, storage representation and actual row accounting.

### C5 — Minor — Security wording loses the distinction between search text and video IDs

**Trigger:** A guest searches for a song using ordinary free text.

**Evidence:** Rules §8, lines 129–130, permits only video IDs beyond the first check. Design §§7.5 and 9 explicitly permit search text and forbid interpreting either input as a `yt-dlp` option.

Passing arguments as a list addresses shell interpretation. The called program can still interpret an argument as an option.

**Smallest viable alternative:** State the complete boundary in one rule.

> Extract and validate video IDs from links at entry. The player accepts validated IDs and search text only. Neither may be interpreted as a shell command or a `yt-dlp` option.

The existing design already supplies this requirement.

### C6 — Minor — The domain-first sequence loses the initial entity inventory

**Trigger:** The Builder starts implementation by selecting the first convenient entity.

**Evidence:** Request line 9 asks for an entity list followed by unit tests. Rules line 113 starts with an individual entity's rules. The request explicitly identifies the one-entity-at-a-time sequence as a coordinator proposal.

I support incremental testing and implementation. An initial inventory still matters because it exposes ownership questions before classes become commitments.

**Smallest viable alternative:**

> List the domain entities and their responsibilities first. Then take one entity at a time, writing its rule and refusal tests before its implementation.

This avoids requiring a complete speculative test suite before any domain code exists.

### C7 — Minor — The mandatory use-case sequence assumes every action changes stored state

**Trigger:** A guest searches, a player reports an already processed event, or a use case returns a refusal.

**Evidence:** Rules §3, line 68, prescribes load, permission, domain rule, save and announcement for every action. Design §§7.5 and 7.9 include private search results and repeated messages that require no state change.

A literal reading encourages unnecessary writes and announcements, both relevant to the usage budget.

**Smallest viable alternative:** Require permission checks where applicable, persistence only for changes, and announcement of committed changes only after successful persistence. Allow queries and unchanged results to finish without writes.

## 3. What I would cut

| Remove or relax | Reason |
|---|---|
| Mandatory classes for every port adapter | A stateless adapter can satisfy the same typed contract without a class. |
| One startup **file** per app | Keep one composition point. File count provides no architectural guarantee. |
| Mandatory snapshot method names for every stored class | Recovery and isolation are the requirements. |
| The illustrative TypeScript block in §2 | It repeats the preceding rules and prematurely fixes an interface. |
| The blanket prohibition on abstractions before a second use | It conflicts with introducing necessary external boundaries on their first use. Limit it to speculative abstractions. |
| Commit prefix enumeration and branch details in the permanent architecture instructions | Retain the existing repository workflow in a short contribution guide or reference it directly. |
| Repeated completion statements in §11 | Replace them with references to the design's acceptance obligations and automated checks. |

I would retain the glossary, layer table, ownership rules, domain-first testing, refusal semantics, security boundaries and free-plan constraints. These prevent expensive misunderstandings.

## 4. Residual candidates

| ID | Trigger and impact | Status |
|---|---|---|
| RC1 | The first configured toolchain may expose limitations in exact naming checks or TypeScript dependency classification. | Verify during initial tooling review. |
| RC2 | Snapshot costs depend on storage granularity, indexes and access patterns. The rules alone cannot establish free-plan compliance. | Deferred to plan review and design §10 measurements. |
| RC3 | The baseline still contains the earlier build order and offline-player wording. | Already identified in the request and prior Council record. No new finding. |

The design's accepted R1–R4 and RC1–RC3 remain closed.

I verified the documented capabilities of [pnpm workspaces](https://pnpm.io/workspaces), [pnpm script execution](https://pnpm.io/cli/run), Vitest, Biome, dependency-cruiser and the relevant Cloudflare runtime behaviour. I could not verify a working combined configuration, actual usage measurements, or the current remote repository state.

**Disposition:** Three open major findings and four minor findings. No additional Product Owner decision is necessary to resolve them.

Architecture Challenger: NOT ACCEPTED bf003e5a30224fdf4f87289492d731edebeccd706b5adc8d777d0cfc44054535