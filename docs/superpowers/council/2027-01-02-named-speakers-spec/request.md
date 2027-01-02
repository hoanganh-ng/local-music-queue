# Request

On 2027-01-02 the Product Owner (PO) asked for a room name in place of the code, and then for an Architecture Council on the design and its implementation plan, "with the best model of Codex".

- Architect: the Claude Code session that wrote the design.
- Challenger: Codex CLI, GPT-6.3-Astra, read-only.
- Baseline: branch `feature/named-speakers`, on dev at 8ea054d. 1685 passing tests.
- Artifact of the first stage: the changes to the approved documents, kept here as `spec-changes-r<n>.patch`. The documents themselves are on the branch.
- Fixed input: everything else in the approved room design, page design, ARCHITECTURE, CONVENTIONS, TESTING, GLOSSARY. Residuals in section 14 of the room design are closed.

## What the PO said

- "I pair the speaker, and create a room, name it "IT", everything the same. And I move to my house, pair another speaker, create a room, name it "living room". And other pair other speaker on their room, name it something like "Cute room"."
- "the fair is one speaker play at a time, so when I'm at home, IT room not play. And IT room stand still, when I'm back, I just choose it."
- "A room [...] is just the place that have a name so we know which is. The speaker, lets assume later it will be moved to other room like transfer to other team (IT to 1st Floor) -> does changing the name is just enough?" They were told: yes, if the same person keeps it; otherwise unpair, and the new owner pairs it with its pairing code.
- Asked whether "IT" should keep the same guest link every day or get a new one at each start as now: "'It works today' is enough. Let's go for plan". Read as: keep today's behaviour, a new room with a new code and an empty queue at each start.

They have seen the drawings (Home and Room mockups on the branch) and have not objected. They have not approved the design or plan yet.

- Pace matters to the PO: earlier rounds chased rare cases and took too long. They like little text and few choices on the page.
- The service is live, with one paired speaker in the office and very few users, known to the PO.

## Facts

- The player's ID is a hash of a secret it keeps on disk, so it is the same after unpairing and pairing again.
- The registry record and each room record are JSON in one row, checked by shape when read; there has been no change of form of the registry before, and added fields of a room have been optional.
- The Worker, the Registry and the Rooms are deployed together, without a guarantee that all change in the same second.
