# Playback and votes check, 2027-01-01

Group 2 of part 2 of the [page design](../superpowers/specs/2026-12-31-page-design.md): pause, resume, volume, skip and skip votes. Before deploying, a script visited a local copy of the cloud with a second, real player. After deploying, the Product Owner used the real address.

**Result:** works in real use. The Product Owner asked for two changes, listed below.

## Before deploying

The owner was in Chrome, and once on a touch phone; guests were in Firefox, in WebKit at phone size and in dark Chrome. The player's sound was measured, not only what the pages said. All 41 checks passed on the third visit.

| Check | Result |
|---|---|
| Pause, for a moment and for 2 minutes, then resume | Silent while paused, and the song goes on from the same place |
| Volume with keys and mouse | The measured sound follows |
| Skip, and skip while paused | The next song plays, or waits while paused |
| Votes | One that skips and one that keeps; the totals are shown |
| Keyboard only | Every control works, and the focus stays on the music side |

**Found and fixed:**

- A quick double tap on **Skip** skipped two songs.
- The volume slider got stuck when the connection dropped during a drag.
- A refusal stayed after it no longer mattered.
- On a phone the page jumped to the top when a vote ended.
- The first fix for double taps swallowed a **Skip** pressed right after **Pause**.

## On the real address

Deployed on 2027-01-01. The player was not restarted. The Product Owner's words the same day: "everything else are good", apart from these two, kept for a later change:

- The note about too few guests is always there, even when nobody wants to skip.
- They do not like the thumb down for a vote to skip.

Which steps and devices they tried was not written down.

## Not checked

- A real iPhone or iPad, and Safari itself. WebKit, its engine, was used instead.
- A screen reader.

**Known:** on a phone 360 pixels wide, with the longest title and a warning during a vote, the owner scrolls to reach the controls.
