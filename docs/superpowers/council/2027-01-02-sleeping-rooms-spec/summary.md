# Council record: sleeping rooms and hosts, design stage

- **Status:** ACCEPTED by both roles after three rounds.
- **Artifact:** `4a7677d32bed676c5d2b6285b3d358b3d2e0aaf0384788ac687aea109c876671` (`spec-r3.md`). Afterwards the Product Owner asked for the word "Wake" on the owner's buttons and for a clearer page with a request. Only those words and that page differ in `docs/superpowers/specs/2027-01-02-sleeping-rooms-design.md`.
- System Architect: ACCEPTED 4a7677d32bed676c5d2b6285b3d358b3d2e0aaf0384788ac687aea109c876671
- Architecture Challenger: ACCEPTED 4a7677d32bed676c5d2b6285b3d358b3d2e0aaf0384788ac687aea109c876671
- Architect: the Claude Code session that wrote the design. Challenger: Codex CLI through Orca, read-only; GPT-6.3-Astra with effort xhigh was requested.

C1 to C11 are closed: one blocker, seven major and three minor. Nothing is left open.

**For the plan**
- An old room's 3-day alarm during the deployment, and a switch between speakers that is handled by mixed versions.
- A stale **Start** cannot wake a room that has woken and fallen asleep again since.

Agreement of the council is not permission to build. That is the Product Owner's.
