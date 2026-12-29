# System Architect, spec stage, round 1

Reviewed: `original.md`, `challenger-1.md`, `request.md` including its correction. Revised document: `spec-r1.md`. This was a document review: nothing was built, run or measured, and I did not re-check the external links the Challenger cites.

New subsection 7.10 was placed last so that existing section numbers, including the Product Owner's reference to 7.7, stay valid.

## Dispositions

### C1: ACCEPT

The draft gave rules for pairing, idle players, one room per owner, codes and the 20-room cap, but no part of the system could own them, because a Room does not exist before it starts and deletes itself when it ends.

Added one **Registry**: a single Durable Object in the same cloud application. There are still two deliverables. It holds pairings, open rooms and codes, and no music or membership rules. An open room keeps playing without it.

Behaviour was narrowed where possible:

- The player uses one connection at a time, to the Registry or to its Room.
- Start room leads to the existing room if one is open.
- There is no waiting list when the service is full.
- A player that drops out during start falls under the existing "speaker offline" rule.
- Replacing or unpairing a player ends the open room, so a room never changes players midway.

A failed start or ended room must never keep a place or a code. How that is guaranteed is plan detail.

Sections: 6, 7.1, 7.2, 7.3, 9, 10.

### C2: REFINE

The five thresholds are the approved 5% written out, so they are accepted as given. The draft's test could not show that running time fits, and its model said nothing about searches, auto picks, player connectivity or service-level work.

- Section 9 defines the reference party and the five limits.
- The automated simulation enforces the four countable limits and checks that objects can sleep.
- Running time is measured by a run at real speed on the real account. The run after build step 5 decides whether the budget is met.
- Idle players get a separate limit: 20 connected all day, at most 5%. This is a new (call).
- The spec now says plainly that 20 such parties in one day would use the whole allowance, and that the rooms-per-day table is a guess until measured.

Sections: 9, 10, 11.

### C3: REFINE

The two halves have different answers.

- **Owner reorder: kept.** The correction in `request.md` records explicit Product Owner approval for the owner to skip, pause, reorder and remove anything. The Challenger did not have this. It therefore needs no (call) marker.
- **Guest directly skipping their own playing song: removed.** It was a designer (call), and it conflicts with approved step 3 of 7.7, "the guest who added the song votes like anyone else". It would let one person override a room voting Keep. Guests can still remove their own waiting songs, which is approved.

No Product Owner question is needed, because the result contains only approved behaviour.

Sections: 7.4, 7.7.

### C4: REFINE

The gap was real. I chose a simpler transition than the one suggested. The Challenger would keep a song in its waiting slot until sound is confirmed, which creates a song that is both waiting and being played.

Instead there is one deciding moment, when the room tells the player to play. The song then becomes the current song and its slot opens. The same moment settles whether an auto pick still gives way.

- Only one current song exists, and the next is chosen only after it has ended, failed or been skipped.
- Each play ends once, so late reports cannot use up another song.
- The player must report started or failed within 60 seconds, so a hung start cannot silence the room.
- The first version does not load the next song early. That avoids a class of cancellation problems, at the cost of a short silence between songs, which build step 1 measures.

Sections: 7.5, 7.6, new 7.10, 10, 11.

### C5: ACCEPT

After three failures the room now pauses itself, reusing the existing pause and the owner's existing Resume, so there is no new state or control. Waiting songs are kept. The count resets on Resume and on any successful start. Adding a song does not restart playback, since the likely cause is a broken `yt-dlp`.

Sections: 7.8, 7.9, 10.

### C6: ACCEPT

Pairing codes now need enough randomness, a signed-in person to enter them, and limited attempts. Length and exact limits stay with the Builder.

Sections: 7.2, 10.

## Other changes

- 7.2: an unpaired player shows a new code when the old one expires; otherwise a headless player would be stuck after 10 minutes.
- 7.3: wrong codes and codes of ended rooms give the same message.
- 7.5: a person can add a song that is waiting only as an auto pick; it replaces the pick. Otherwise the duplicate rule would work against "auto songs give way".
- 7.6: an auto pick that arrives after a person has added a song is discarded.
- Status now says the document is under Council review.
- New section 14 lists accepted residuals.

## Residuals

R1 to R4 are carried over as closed by the Product Owner. Added by Architect defence:

- **RC1:** departed guests count for up to an hour. This follows from the approved vote rule.
- **RC2:** a very long song holds the speaker until it is skipped, voted out or finished.
- **RC3:** a song added in the seconds while an auto pick is starting waits for that auto song.

The Challenger's "deferred to plan review" items are agreed and stay deferred.

## Questions for the Product Owner

None block this stage. Two (call) choices are worth pointing out at their review, because people will notice them:

1. Guests can no longer directly skip their own playing song.
2. There is a short silence between songs.
