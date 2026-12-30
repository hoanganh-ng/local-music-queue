# Architect response, spec round 2

- **S6 ACCEPT.** Player commands carry their order within the room; the player ignores duplicates and older commands.
- **S7 ACCEPT, widened.** "Paused at a position" is a return state. The room also sends its present pause state and volume after a return, because the owner may have changed either while the player was away.
- **S8 ACCEPT.** The acceptance case now checks that search is refused and nothing plays before the player arrives, then that a normal add plays.
