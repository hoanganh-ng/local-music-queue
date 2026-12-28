# System Architect, spec stage, round 2

## C7: ACCEPT (minor, non-blocking; clarification proposed, not applied)

The Challenger is right. Section 7.3 says ending a room "stops the music", but the cloud cannot reach a disconnected player, and 7.9 lets that player finish what it can of the current song. Both statements are intended; 7.3 is worded too broadly. No new mechanism is needed: the player never loads the next song (7.10), so at most the current song continues, and on reconnecting it asks the Registry where to go (7.3).

`spec-r1.md` was not edited. Proposed wording for the coordinator to put to the Product Owner:

In section 7.3, replace

> - Ending a room deletes all its data, stops the music, frees its place and its code, and returns the player to waiting. The pairing remains.

with

> - Ending a room takes effect at once: it deletes all the room's data and frees its place and its code. A connected player stops the music immediately and returns to waiting. A player that is offline cannot be told, so it may finish the current song, but it plays nothing after that; when it reconnects it stops, drops the old room and returns to waiting. Ending a room does not remove the pairing.

Applying this changes the digest, so both roles would need to confirm the new revision. If it is not applied, 7.3 should be read this way at the plan stage.

## Acceptance

I recomputed the SHA-256 of `spec-r1.md`; it matches the digest the Challenger accepted. C1 to C6 are closed, and there is no open blocker or major finding. I accept this exact revision for the spec stage. This is not Product Owner approval or permission to implement. Real playback and actual Cloudflare usage remain untested, with checks for both in sections 10 and 11.

System Architect: ACCEPTED 0bd712947f07e72a4408593a16aeba0be267011d53276e759d16910d02aa3d95
