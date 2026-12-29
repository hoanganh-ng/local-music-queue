# Testing

Test the core thoroughly, everything else lightly.

| Where | What to test |
|---|---|
| Domain | Every rule and every refusal, written before the code |
| Use cases | Main path, permission, repeated or late messages, using in-memory ports |
| Cloud | In Cloudflare's local runtime: unloading, reconnecting, Registry cases |
| Player | With stand-ins for `yt-dlp` and the browser |
| Pages | Main journeys only |
| Usage | The simulated party stays within the free plan budget |

- Every check in [design](superpowers/specs/2026-12-28-shared-speaker-room-design.md) section 10 is required when due. Real-account usage and the real speaker are checked outside `pnpm check`; record the results.
- First list all entities and what each is responsible for. Then, one at a time: list its rules, write its tests, build it.
- Name tests as the rule they prove: `refuses a sixth waiting song from the same person`.
- Test behaviour through public functions, not internals. No mocking of our own domain.
- A bug fix starts with a test that shows the bug.
- No coverage target. Automated tests never contact YouTube.
