# Architect response, round 1

- **F1 ACCEPT.** On "room ended", or on learning that it belongs to no room or another one, the player stops and forgets the play. While merely disconnected it keeps playing, as design 7.9 says.
- **F2 ACCEPT, kept small.** The room refuses the first message after the session expires and closes the connection. Signing out tells the browser's other tabs to disconnect and drops their unanswered actions. No session list is added: a copied cookie staying valid until expiry is stated as a limit.
- **F3 ACCEPT.** The one-at-a-time stretch now runs from loading to handing messages to the connections, includes the first view, and excludes waiting for the Registry.
- **F4 ACCEPT.** The remove step is gone. Only the Room deletes itself, after the release is confirmed.
- **F5 ACCEPT.** The outcome is stated as a requirement for both objects and a failing write is tested.
- **F6 ACCEPT, and the cause reduced.** The browser remembers the room instead of the tab, so a chat link opened in a fresh tab also connects directly. Both kinds of opening are measured, and the mix is stated.
