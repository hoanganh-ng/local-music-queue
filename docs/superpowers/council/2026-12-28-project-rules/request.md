# Request and evidence packet

Artifact: project rules (`AGENTS.md`), reviewed with the spec-stage protocol. It is a rules document, not a product spec or plan. There is no application code yet.
Baseline design: docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md, approved by the Product Owner; one Council clarification (C7) and a new build order are still to be written into it.

## Product Owner decisions

- The previous app was many small parts, hard to deploy, update or handle. It also claimed Clean Architecture.
- Follow Clean Architecture. Start from the core (domain): list the entities, then unit test them first.
- "TDD is tons of testing": wants testing concentrated on the domain, not everywhere.
- "I'd like OOP, all's typed, but not for all": object-oriented where it helps, everything typed, not OOP for everything.
- Set up build rules: Clean Architecture, code conventions, and similar.
- TypeScript, one repository, two deliverables, Cloudflare free plan.

## Proposed by the coordinator, not approved by the PO; challenge freely

- The class / type / function split, snapshots, use cases as functions, no inheritance.
- pnpm, Vitest, Biome, dependency-cruiser. Branch and pull request workflow. One entity at a time.
- Working on one entity at a time rather than writing all entity tests before any code.

## Useful questions

- Do the rules contradict the approved design or each other?
- Are the [auto] rules really enforceable by the named tools?
- Does the class and snapshot approach fit Durable Objects that unload, and the usage budget in design section 9 (row reads and writes)?
- What is too much, and could be cut? The file is loaded into every AI session, so length has a cost.

## Added by the Product Owner while round 1 was running

- "I don't want a massive long file or function, so each file or function will reflect for a specific thing, specific purpose." The coordinator added three lines to section 5: one purpose each; at most 40 lines per function and 200 per file (Biome `noExcessiveLinesPerFunction`, `noExcessiveLinesPerFile`, blank lines skipped); split by meaning. The numbers are the coordinator's proposal.
- The PO then asked whether 40 and 200 are too strict. The coordinator agreed; 50 per function and 300 per file are proposed, 100 per page component by the Architect. The PO has not yet confirmed the numbers.
