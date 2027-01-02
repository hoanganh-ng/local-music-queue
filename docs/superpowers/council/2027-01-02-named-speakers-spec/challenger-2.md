# Named speakers · Spec review 2

- **C1 closed.** Switching ends only the confirmed room and keeps both pairings and names. Unpairing an idle speaker leaves the other speaker's room alone. Stale confirmations spare later pairings and rooms (`2026-12-29-use-cases-and-ports.md:50–53,67–69`, `2026-12-31-page-design.md:246`).
- **C2 closed.** The remembered room shows only its code, including in the signed-out mockup (`2026-12-31-page-design.md:127,265`, `home.html:177,185`).
- **C3 closed.** Confirmation rechecks the room and target connection before closure. If the next start fails after closure, Home tells the owner both outcomes and offers another try (`2026-12-28-shared-speaker-room-design.md:122–124,129–130`, `2026-12-31-page-design.md:261`).
- **C4 closed.** Home promises one open room. Only one player receives new songs. An offline player may finish its current song (`home.html:200`, `2026-12-28-shared-speaker-room-design.md:121,125,137`).
- **C5 retained · Minor, duplicate names only.** Pairing order distinguishes unnamed speakers. Whenever two speakers named “IT” are both ready, the owner still has to guess which card to rename or unpair (`2026-12-28-shared-speaker-room-design.md:112`, `2026-12-31-page-design.md:259–262`, `architect-1.md:7`). A small pairing-order hint beside matching labels on Home and in confirmations would preserve the owner's exact names. This can wait.

The corrections introduce no new blocker or major finding.

VERDICT: ACCEPTED 17f0680a8608a1d9d57efdef928791d3e904c65645a9baa3a603b50ff125086c
