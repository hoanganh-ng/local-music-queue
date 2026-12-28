# System Architect: Round 1

Reviewed: `original.md` (`bf003e5a…`), `challenger-1.md`, `request.md`, the design, and the round 1 draft (`a5d0a3f2…`).
Revised rules: `rules-r1.md`, SHA-256 `8a8cc72951c62951b3d85e025100c0bc677e9241e0aef69723afadd7b24e5202`, 1,296 words (draft: 1,270).

Evidence is public documentation read on 2026-12-28. No tool was installed or run, so no combined configuration has been tested.

## Findings

| ID | Disposition | Reason | What changed |
|---|---|---|---|
| C1 | ACCEPT | Cloudflare requires a Worker's handler to be the default export, and Durable Objects require ES modules. Biome's `noDefaultExport` would reject it. | Section 5 allows a default export where a platform or tool needs one. This also covers tool configuration files. |
| C2 | REFINE | Correct that the marks overclaimed. Besides narrowing them, two gaps can be closed with the named tools. | See "Automatic rules" below. Outside data, including `JSON.parse`, is `unknown` until validated; this is a review rule. |
| C3 | ACCEPT | Design section 10 requires checks the rules left out. | Section 6 makes design section 10 binding when due, separates the checks done outside `pnpm check`, and adds Cloud and Player rows. Section 11 points to section 6. |
| C4 | REFINE | The risk is loading or saving too much, not snapshots themselves. Classes still need a way back from storage. | No required method names. Save what cannot be worked out again or safely lost. Each saved class is rebuilt on its own. Use cases load only what they need. |
| C5 | ACCEPT | The design allows search text and forbids reading input as a `yt-dlp` option. A list of arguments stops only shell interpretation. | Section 8 states both boundaries. |
| C6 | ACCEPT | It restores what the Product Owner asked for: list the entities, then test them. | Section 6 starts with the full entity list, then one entity at a time. |
| C7 | ACCEPT | Writing or announcing when nothing changed uses the free allowance for nothing. | Section 3: save and announce only real changes, and announce only after saving succeeds. |

## Suggested cuts

| Cut | Disposition | Reason and result |
|---|---|---|
| Classes required for port adapters | ACCEPT | A typed function or object can satisfy a port. Removed. |
| One startup file | ACCEPT | Now "one place at startup". |
| Fixed snapshot method names | ACCEPT | See C4. |
| TypeScript example | ACCEPT | Removed. One inline example keeps the shape of a refusal. |
| Ban on abstractions before a second use | REFINE | Ports are now clearly the exception. The rule stays for everything else, because the Product Owner's complaint was too many small parts. |
| Commit prefixes and branch details | REFINE | Cut to one short line each. No contribution guide exists to refer to. The warning about `main` stays. |
| Repeated completion statements | ACCEPT | Section 11 is now two lines. |

## Automatic rules

| Rule | Tool and evidence | Limits |
|---|---|---|
| Layer direction, no imports between apps, no outside packages in core | dependency-cruiser path and dependency-type rules | None found in the documentation. |
| Web imports only types from core | dependency-cruiser `type-only` | Documented as available only for TypeScript sources with `tsPreCompilationDeps` switched on. |
| No `fetch` or timers in core | TypeScript, by compiling core without browser, Node or Cloudflare types | My reasoning about compiler settings; not run. Tests need a separate configuration. |
| No `Date` in core | Biome `noRestrictedGlobals` | `Math.random` cannot be banned this way without banning all of `Math`, which vote counting needs. Randomness stays a review rule. |
| No written `any`, `value!` or `@ts-ignore` | Biome `noExplicitAny`, `noNonNullAssertion`, `noTsIgnore` | Does not catch an `any` that comes from a library. `noUnsafeTypeAssertion` is still experimental, so it is not required. |
| Names | Biome `useNamingConvention`, `useFilenamingConvention` | Documented strict case forbids two capitals in a row, so `IRoom` should fail. Page component names need custom settings. Exact settings not tested. |
| Named exports | Biome `noDefaultExport` | Needs exceptions for the files in C1. |
| Size limits | Biome `noExcessiveLinesPerFunction` (since 2.0.0) and `noExcessiveLinesPerFile` (since 2.3.12) | Both have `maxLines` and `skipBlankLines`. The function rule counts the body only. |

Several of these Biome rules are off by default or report only a warning or information. The introduction therefore says that breaking an automatic rule must make `pnpm check` fail; the setup must raise each one to an error.

## Size limits and single purpose

**The numbers await Product Owner confirmation:** 50 lines per function, 100 per page component, 300 per file, blank lines not counted, tests exempt.

- 40 and 200 were too strict. A cohesive class such as `Room` could be split only to satisfy the number, which recreates the scattered parts the Product Owner complained about. 50 and 300 are Biome's documented defaults.
- Page components get 100 because markup is long but simple. This is a Biome override by file path. If the chosen framework keeps markup outside functions, as Vue and Svelte do, the 300-line file limit is the one that matters; Biome's support for those files is experimental.
- An exception uses a Biome suppression comment. Biome's documentation says the reason is required.
- "If describing it needs 'and', split it" is removed because it pushes towards fragments. The rules now say that a class with its methods is one thing, that small types and functions stay beside the only code that uses them, and that a split needs its own purpose and a clear name.

## Other changes

- Classes are for state that changes under rules. Identity alone no longer justifies one, as the Challenger suggested.
- Page components use `PascalCase`; the draft would have required `camelCase`.
- Removed as repeated or implied: the usage-test line in section 7, "adapters translate", "web shows state", "classes may implement a port", and the separate formatting rule. Biome still checks formatting.

## Residuals

- RC1 stays open until the first tooling setup. It should include one deliberate violation of each automatic rule to show that `pnpm check` fails.
- RC2 stays with plan review and the design's measurements.
- RC3 needs no change here.
- `AGENTS.md` still holds the earlier draft. It was outside this task and needs replacing once the rules are accepted.

## Product Owner questions

1. Are 50 lines per function, 100 per page component and 300 per file acceptable, with rare exceptions that state a reason?

Architect position: the revised rules are ready for Challenger re-review. This is not an acceptance.
