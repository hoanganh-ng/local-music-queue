# Architect response, plan round 2

- **P10 ACCEPT.** `isAccepted` sends an empty player report to a copy of the saved world. Every stop of ending, replacing and unpairing checks it before the wake-up: accepted while the room is live, refused once closing is saved. The wake-up-only recovery check is undisturbed. Removing the closing check in the prototype fails five tests.
- **P11 ACCEPT.** Task 13 has a full test: skip, volume change, newer command first, both twice. `follow` is the stand-in player. Task 16 no longer mentions a skip its scenario lacks; it repeats deliveries only.
- **P16 ACCEPT.** `voteBlocked` comes from `Room.openVote` on a restored copy, limited to the two reasons that only change with an event. The current song's `canRemove` is false. Checks are in Tasks 11 and 14.
- **P17 ACCEPT.** Settling releases a place only if the room is still in `starting` in that same save.
