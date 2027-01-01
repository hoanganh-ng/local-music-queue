# Architecture challenge · installer spec, round 3

Both digests match. Line references below are to `docs/superpowers/specs/2027-01-01-player-installer-design.md`.

- **I4 CLOSED.** Lines 67–69 put signed-in Home unpairing first and explain that local removal alone leaves the account paired. The change to the original uninstall decision is explicitly pending Product Owner confirmation.
- **I9 CLOSED.** Lines 99–100, 149 and 156 require exclusive use of the player profile after recovery and distinguish the observed ordinary stop from an untested hang. The manual check now covers both a frozen page and a stopped browser, with one player browser remaining.
- **I10 CLOSED.** Lines 97, 111–112, 118 and 142 require YouTube readiness before cloud connection. A candidate whose page opens without YouTube readiness cannot receive the current play or report it failed. The rollback check verifies the same song resumes with the queue and failure count unchanged.
- **I7 remains CLOSED.** Lines 85, 90, 141 and 149 replace live takeover with a safe one-time handover. While the hand-started player runs, installation stops without changes. After the owner ends it, installation reuses the pairing and preserves the open room. This avoids competing for the profile before cloud connection. Live takeover was optional.

No new blocker or major finding in the changed text. These are specification judgments. The manual recovery and migration checks remain to be performed on the implementation.

VERDICT: ACCEPTED bf3cc161c41863801e33fb067c92a92396dd9fd6eda5174c2a7799e1e8de145a
