# Request

On 2027-01-02 the Product Owner (PO) asked for archived rooms (issue #72), shaped the idea in a conversation, and then asked for an Architecture Council on the design.

- Architect: the Claude Code session that wrote the design.
- Challenger: Codex CLI, GPT-6.3-Astra, read-only.
- Baseline: branch `feature/sleeping-rooms`, with dev at 7d1e172 merged in. 1718 passing tests. That version is live.
- Artifact of this stage: the design, kept here as `spec-r<n>.md`. The mockup `docs/superpowers/specs/2026-12-31-page-design/sleeping.html` belongs to it.
- Fixed input: the room design, page design, ARCHITECTURE, CONVENTIONS, TESTING and GLOSSARY, except where section 9 of the design changes them. Residuals in section 14 of the room design are closed.

## What the PO said

- "How about we have something like a cache room [...] This is the achieved room, appear when room hit its idle limits. And it's actually gone after a month. I think this feat should have its own PR."
- Told that each speaker could instead keep its own room that sleeps and that **Start** wakes, without a list, gone a month after its last use, on **End room** or on unpairing: "sleeping rooms is really sounds."
- Asked whether a colleague may wake the room when the owner is away: "they should be able to wake the room. But it's need something from speaker to prove that they're in the room by physically."
- Then, on a code that the speaker says aloud: "there's a case that I'm at home and want music at my home speaker. Waking the office up is going to stop my home speaker. [...] How about we will have a temporary owner, who wake the speaker. The code is send to me (owner) and I will give it. My IT room still play (by temp owner) and my home speaker play as I'm owner."
- Offered a right that lasts: "Minh has to ask me when he press the "wake room" for code, so I'll go to IT room page and see the code somewhere, copy and give it to him."
- "yes the allow button is good. And do we need an expired" They were told: yes, 1 hour, so that music does not start in an empty office.

Earlier the same day: "the fair is one speaker play at a time, so when I'm at home, IT room not play. And IT room stand still, when I'm back, I just choose it." The later words replace the first half for a room that someone else runs.

They have been given the design, the drawings and the list of calls, and have answered with the wish for this council. They have not approved the design.

- Pace matters to the PO: earlier rounds chased rare cases and took too long. They like little text and few choices on the page.
- The service is live, with a few paired speakers and very few users, known to the PO.

## Facts

- Today a room is open or deleted. Ending by hand, by time, by switching and by unpairing all go through the same saved closing.
- A room's record and the Registry's record are JSON in one row each, checked by shape when read. The Registry's form changed once, on 2027-01-02.
- The Worker, the Registry and the Rooms are deployed together, without a guarantee that all change in the same second. Installed players are updated by hand.
- The cloud sends no notifications of any kind.
