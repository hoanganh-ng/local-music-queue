# Architect response, spec round 1

- **S1 ACCEPT, different fix.** The room is ended completely before the Registry changes the pairing. While the room is live the old pairing is still valid; once the pairing changes there is no room left that would accept the old player. This also removes the Registry's memory of revoked rooms. Cost: an interruption between the two leaves the room ended and the pairing unchanged, and the owner repeats the request. The confirmation already said the room would end.
- **S2 ACCEPT, widened.** The rule covers every play the room finishes by itself, including a start timeout, not only skips.
- **S3 ACCEPT.** The return report now says loading, sounding, ended, failed or nothing. A start that happened while away is recorded once, also when the song has since ended.
- **S4 ACCEPT, widened.** B1 tells the waiting player to go to the room. The room also opens with its speaker offline until the player connects. Otherwise a song added in that second would be commanded to nobody and fail after 60 seconds.
- **S5 ACCEPT.** Newest means asked last.
