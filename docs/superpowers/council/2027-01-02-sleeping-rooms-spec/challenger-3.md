# Sleeping rooms and hosts · Architecture challenge · Round 3

**C2 CLOSED** — Every Start carries the destination shown, even without a question. A stale Ready card cannot wake a sleeping room. A mismatch leaves both rooms unchanged. If the destination is already open, the owner simply enters it and the runner stays the same (`spec-r3.md:123–124,135–137`, `architect-2.md:5`).

**C3 CLOSED** — The song stays current, outside the waiting queue. Wake requests a new play at the saved position, or zero if unheard (`spec-r3.md:67,74`). The player times each play ID separately (`apps/player/src/asked-song.ts:13–17`, `apps/player/src/speaker.ts:177–188`). After a simulated minute asleep, the existing player gave both fresh requests the full 45 seconds and asked for sound at 0 and 17 seconds respectively.

The mockup now leaves Living room open after End or Unpair on sleeping IT (`docs/superpowers/specs/2026-12-31-page-design/sleeping.html:193–194,223–224`). No new blocker or major arose from the changes.

**For the plan** — Check that a stale Start cannot wake the same room after it has woken and fallen asleep again, even though its link is unchanged.

VERDICT: ACCEPTED 4a7677d32bed676c5d2b6285b3d358b3d2e0aaf0384788ac687aea109c876671
