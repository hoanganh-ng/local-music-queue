# First song check, 2026-12-31

**Address:** https://music-queue.somestuffs.workers.dev, first deployed on this day.
**Machine:** the Product Owner's Ubuntu computer, as speaker and as the owner's page. Sound through Bluetooth earphones.
**Guest:** the Product Owner's phone, on mobile data.

**Result:** the first song played on the real address. A guest on another network added it by its link.

| Step | Result |
|---|---|
| Sign in with Google, two personal accounts | Works, after the client secret on Cloudflare was corrected |
| Sign in with a work Google account, tried later the same day | Works, as reported by the Product Owner |
| Pair the player and start a room | Works |
| Send the link through chat, join on the phone, add a song, hear it | Works |
| A second song follows | By itself, with almost no silence. Judged by ear, not measured |
| Stop the player during a song and start it again | The song goes on |
| Sign out on the Home page with the room open in another tab | The room tab asks to sign in. The music goes on, as designed: the room belongs to everyone in it |
| End the room during a song | The music stops, and both pages say that the room has ended |

**Found:** the Room page had no way to the Home page, where people sign out. It now has a link.

## Not checked

- An office computer or the office network.
- The silence between two songs, in seconds.
- A laptop that sleeps while the page is open.
- The usage of Cloudflare's daily allowance: see [early usage check](2026-12-31-early-usage.md).
