# Request and evidence packet

Stage: plan. Repository: branch docs/project-rules at fcbbae4. No application code yet.
Plan: original.md (sha256 db181ce5ba2a008df1e8a265f2e8034882f6f869ae3ff13e9b6be0e670eacbbc). Spec baseline: spec.md (sha256 98be810d411b910a33e61ca4c5b4147717e573a32636d1df96de72b26b8b3ec2).

## Spec baseline

The Council accepted spec revision 0bd71294... The Product Owner then approved it, and two edits were made: the C7 wording proposed by the Architect, and a new build order the Product Owner asked for (core first). spec-delta.diff shows exactly those edits. Both roles must confirm the delta before the plan can be accepted.

## Product Owner decisions

- Clean Architecture, starting from the domain. List all entities, then unit test and build them, one entity at a time.
- Object-oriented where it helps, not for everything; everything typed.
- Small files and functions, each with one purpose: 50 lines per function, 300 per file.
- Testing concentrated on the domain, not everywhere.
- Must fit Cloudflare's free plan.
- Rules approved: AGENTS.md, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/TESTING.md, docs/GLOSSARY.md.
- Plan covers build steps 1 and 2 only. Later steps get their own plans.

## Planning convention

Plans fix files, names, signatures, spec values and test assertions. Bodies are left to the implementer when signature and tests determine them. Do not ask for full code.

## Evidence

- Verified on 2026-12-28 in a scratch project with the listed versions: tsc, Biome and dependency-cruiser each reported the violations listed in Task 2 step 7, and Vitest ran a test. App rules were also tried with sample files, by relative import only, not by package name.
- mpv and yt-dlp are not installed here; Task 1 has not been run. The plan's tests have not been executed: no entity exists yet.

## Accepted residuals (closed)

Spec R1-R4 and RC1-RC3.

## Product Owner decision after round 2 (settles C8)

Asked to choose between rewording the rule and loading rooms in parts, the Product Owner chose rewording. Now in docs/ARCHITECTURE.md and in section 9 of the design:

> A room's live state is one small record, loaded and saved together. Never read the activity log, or one row per person or song, for a small event.

The general use case rule "Load only what is needed" stays; this specific rule decides what that means for a room.
The spec baseline is now spec-r2.md (sha256 aa08fd3612e07afbb8f4c4a08024eb99250d97291068714c930c87850858ba05); that sentence is its only change from spec.md. Both roles must confirm it.
