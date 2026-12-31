# Request

Plan stage of the first song council. The Product Owner asked for the plan on 2026-12-31 after the specification was accepted.

- Accepted specification: `377e0ae18ece6fbfd72f6b3c5b3d38ae6d287ce4dd5e5c4c58537f8ec264f740` (`spec.md`), record in ../2026-12-31-first-song-spec/. It is frozen here.
- Architect: the Claude Code session that wrote the plan. Challenger: Codex CLI, read-only.
- Code baseline: 568066e (dev), 498 passing tests.
- Residuals R1-R4 and RC1-RC4 are closed. The Product Owner accepts that a person can be in two rooms at once with two tabs (issue #48).
- Vendor facts are in ../2026-12-31-first-song-spec/request.md. Also checked by running them: Node 24's WebSocket sends an Authorization header given as an option; @cloudflare/vitest-plugin 1.13.2 exports evictDurableObject, evictAllDurableObjects, runDurableObjectAlarm, runInDurableObject. Its documentation shows `cloudflareTest({ wrangler: { configPath } })` and does not mention Vitest projects.
