# Request

On 2026-12-31 the Product Owner chose to build step 4 of the room design as "one song end to end, then widen", approved the first song design in conversation with a Copy link button added, and asked for the specification to go through a council before planning.

- Architect: the Claude Code session that wrote the specification.
- Challenger: Codex CLI, read-only.
- Baseline: branch docs/cloud-player-page-plan at fa9296d, code at 568066e (dev), 498 passing tests.
- The three edits listed in section 10 of the specification are part of the review. They are already in the branch.
- The rest of the approved design, ARCHITECTURE, CONVENTIONS, TESTING and GLOSSARY is fixed input. Residuals R1-R4 and RC1-RC3 (design section 14) are closed. The Product Owner also accepted RC4 with this specification.
- Most listeners are expected to be office workers at computers in one room, joining from a link in chat.

## Facts checked on 2026-12-31 in the vendors' documentation

- Durable Objects: incoming WebSocket messages are billed 20 to 1, outgoing ones and protocol pings are free, automatic responses do not wake the object. Opening a connection is one request.
- A pending outbound connection, timer or call keeps an object awake. An attachment on a connection may hold 16,384 bytes and is lost when it closes.
- Writes with no await between them are stored atomically. The documentation says alarms follow the same rules as other storage operations but does not explicitly promise this for an alarm together with SQL writes.
- With a compatibility date of 2026-02-24 or later, deleteAll also deletes the alarm.
- An alarm that throws is retried up to 6 times with growing delays.
- Free plan Worker requests have 10 ms of processor time. The limit for Durable Objects on the free plan was not found stated explicitly; 30 s is the documented default.
- Static files are free unless the Worker is set to run first for them.
- @cloudflare/vitest-plugin 1.13.2 supports Vitest 5 and can unload objects and run alarms in tests.
- Google: name and picture are never guaranteed in the ID token.
- YouTube's player error 153 means the page sent no Referer or equivalent identity. Players must be at least 200 by 200 pixels.

Not verified: that a workers.dev address is reachable from the listeners' office, and that their Google accounts may sign in to outside apps.
