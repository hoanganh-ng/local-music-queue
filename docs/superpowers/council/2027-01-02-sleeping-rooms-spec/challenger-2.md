# Sleeping rooms and hosts · Architecture challenge · Round 2

Nine findings closed. Two remain major in step 1. I found no further blocker or major introduced by the revision. Line references to R2 are to `spec-r2.md`.

## C2 RETAINED · Major · Start can wake a room absent from the card

R2:124,135–136 protects the opening named in a confirmation. There is no confirmation when the owner runs nothing, and no prior opening on a **Ready** card.

**Trigger.** Robin leaves Home showing IT as Ready. On a phone Robin starts IT, pauses a song and later lets IT fall asleep. Pressing Start on the stale card can now play that song instead of creating an empty room (R2:72–75,83,120). One owner and one stale view suffice. Home keeps the old cards during a refresh (`apps/web/src/use-home.ts:155–164,200–204`). Today's Start names only the pairing and the room to stop (`apps/web/src/speaker-start.ts:17–23,33–37`, `apps/cloud/src/room-entry.ts:19–22`).

**Smallest fix.** Every Start must still match the destination shown, either no room or that particular sleeping room in that sleep. On mismatch refresh without waking anything or putting the source to sleep. No extra question is needed.

## C3 RETAINED · Major · Sleep can exhaust a starting song's time

Keeping the song current solves the duplicate and five-slot problem. A song is already current while **Starting** (`docs/superpowers/specs/2026-12-28-shared-speaker-room-design.md:235–242`). Reusing its play as proposed in `architect-1.md:7` can still lose it (R2:20–21,67–75,133–135).

**Trigger.** Robin switches speakers while IT is loading X, before sound starts, then wakes IT a minute later. This fails every time the original start is still recorded. Even a delivered room-ended message clears only the in-memory play and reports (`apps/player/src/cloud-connection.ts:170–178,225–228`). The player remembers the first request by play ID until sound starts (`apps/player/src/asked-song.ts:13–28`, `apps/player/src/speaker.ts:149–155,208–216`).

Restart renews the cloud deadline with the same ID (`packages/core/src/domain/play.ts:80–87`). After 45 seconds the installed player immediately reports failure without trying sound (`apps/player/src/speaker.ts:7,177–188`). The room removes X (`packages/core/src/domain/playback.ts:83–105`). I reproduced this in memory with the existing player and playback code. Already-started X resumed correctly. Loading X failed with five waiting songs untouched.

**Smallest fix.** Keep X current at its saved position, zero if it never started. Give it a fresh play ID on wake so sleep consumes none of its startup allowance. Keep the existing restart limit within an opening. This needs no player update or queue exception.

## Closed findings

- **C1 CLOSED** — Recovery preserves the room and code, distinguishes accepted wakes and releases unused places (R2:62,134–135,138,143–151).
- **C4 CLOSED** — Failure pause still requires Resume (R2:75,175).
- **C5 CLOSED** — View room works offline without starting music. Both Start buttons confirm switches (R2:120–127, `sleeping.html:179,186,202,219–222`).
- **C6 CLOSED** — Existing rooms continue under their owners, saved endings finish, incompatible actions refuse and step 1 stands alone (R2:136,141,150,159).
- **C7 CLOSED** — Pairing routes each player independently. Only the caller's own opening can be switched. Allow never switches (R2:89,104,112,123–124,137–139).
- **C8 CLOSED** — The exact request must still be live at acceptance. Failed approval cannot start music later (R2:98–105,148–153).
- **C9 CLOSED** — Sleeping access, request visibility and expiry are consistent across entry paths (R2:69–70,106,112,127–129).
- **C10 CLOSED** — Request controls stay on the room page, active pages count against usage and busy runners get guidance (R2:95,104,122,140).
- **C11 CLOSED** — Last use starts the room's 30 days, repeated use can retain past members and a fresh room gets a new code (R2:76,79,83–85,172, `request.md:14`).

## For the plan

- Cover an old Room's unattended three-day alarm during rollout as well as mixed versions handling a switch (R2:136,141, `request.md:31`).
- Keep Living room open after ending or unpairing sleeping IT. The mockup currently returns to unrelated card states (`docs/superpowers/specs/2026-12-31-page-design/sleeping.html:189–193,221–222`).

VERDICT: CHANGES REQUIRED 349042a95a2e4e292658547b275e8e2a0d9f3c9863547982d3c1bca1dd413f28
