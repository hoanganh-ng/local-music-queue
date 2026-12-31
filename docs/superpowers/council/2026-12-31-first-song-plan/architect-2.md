# Architect response, plan round 2

- **P14 ACCEPT.** `room-ended` is the last message to a page and settles its unanswered actions, including the owner's own request. Tested with real sockets, also while the place cannot be released yet.
- **P11 ACCEPT.** The stand-in server test compares report numbers across the reconnection and expects position number 1 on the new connection.
- **P15 ACCEPT.** The browser opens after the player has announced itself, so the older copy is already told to stop, and a profile still in use is tried again for a short while. Covered by a stand-in and the hand check.
